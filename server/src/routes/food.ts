import {createHmac,randomBytes,timingSafeEqual,scrypt as scryptCallback} from "node:crypto";
import {promisify} from "node:util";
import {Router,type Request,type Response,type NextFunction} from "express";
import mongoose,{Schema} from "mongoose";
import {z} from "zod";
import {env} from "../config/env.js";
import { canTransitionLot, evaluateControlPoint, evaluateInspection, wouldCreateLotCycle } from "../food-safety.js";
import { canTransitionRecall, resolveRecallScope, scoreNonconformanceRisk } from "../recall.js";

const scrypt=promisify(scryptCallback);
const roles=["owner","admin","quality_manager","facility_manager","auditor","viewer"] as const;
type Role=typeof roles[number];
type Session={userId:string;organizationId:string;role:Role;name:string;email:string};
type AuthRequest=Request&{session?:Session};

const model=<T>(name:string,schema:Schema<T>)=>(mongoose.models[name] as mongoose.Model<T>|undefined)||mongoose.model<T>(name,schema);
const User=model("FoodShieldUser",new Schema({name:{type:String,required:true,trim:true},email:{type:String,required:true,lowercase:true,unique:true,index:true},passwordHash:{type:String,required:true},organizationId:{type:Schema.Types.ObjectId,required:true,index:true},role:{type:String,enum:roles,required:true},active:{type:Boolean,default:true}},{timestamps:true}));
const Organization=model("FoodShieldOrganization",new Schema({name:{type:String,required:true,trim:true},slug:{type:String,required:true,unique:true}},{timestamps:true}));
const Supplier=model("FoodShieldSupplier",new Schema({organizationId:{type:Schema.Types.ObjectId,required:true,index:true},code:{type:String,required:true,uppercase:true,trim:true},name:{type:String,required:true,trim:true},category:{type:String,enum:["ingredient","packaging","logistics","cleaning","equipment","other"],required:true},contactName:{type:String,required:true,trim:true},email:{type:String,required:true,lowercase:true,trim:true},phone:{type:String,trim:true,default:""},country:{type:String,required:true,trim:true},certifications:[{type:String,trim:true}],status:{type:String,enum:["pending","approved","on_hold","blocked"],default:"pending"}},{timestamps:true}).index({organizationId:1,code:1},{unique:true}));
const Facility=model("FoodShieldFacility",new Schema({organizationId:{type:Schema.Types.ObjectId,required:true,index:true},code:{type:String,required:true,uppercase:true,trim:true},name:{type:String,required:true,trim:true},type:{type:String,enum:["manufacturing","processing","warehouse","distribution","retail","laboratory"],required:true},address:{type:String,required:true,trim:true},city:{type:String,required:true,trim:true},region:{type:String,required:true,trim:true},country:{type:String,required:true,trim:true},timezone:{type:String,required:true,trim:true},licenseReference:{type:String,trim:true,default:""},status:{type:String,enum:["active","suspended","closed"],default:"active"}},{timestamps:true}).index({organizationId:1,code:1},{unique:true}));
const Audit=model("FoodShieldAudit",new Schema({organizationId:{type:Schema.Types.ObjectId,required:true,index:true,immutable:true},actorId:{type:Schema.Types.ObjectId,required:true,immutable:true},action:{type:String,required:true,immutable:true},resourceType:{type:String,required:true,immutable:true},resourceId:{type:Schema.Types.ObjectId,required:true,immutable:true},details:{type:Schema.Types.Mixed,immutable:true},at:{type:Date,default:Date.now,immutable:true}},{versionKey:false,strict:true}));

const fail=(res:Response,status:number,code:string,message:string)=>res.status(status).json({error:{code,message}});
const asyncRoute=(fn:(req:AuthRequest,res:Response,next:NextFunction)=>Promise<unknown>)=>(req:Request,res:Response,next:NextFunction)=>{void fn(req as AuthRequest,res,next).catch(next);};
const hashPassword=async(password:string)=>{const salt=randomBytes(16).toString("hex");const key=await scrypt(password,salt,64) as Buffer;return salt+":"+key.toString("hex");};
const verifyPassword=async(password:string,stored:string)=>{const [salt,hex]=stored.split(":");if(!salt||!hex)return false;const key=await scrypt(password,salt,64) as Buffer;const expected=Buffer.from(hex,"hex");return key.length===expected.length&&timingSafeEqual(key,expected);};
const signToken=(id:string)=>{const payload=Buffer.from(JSON.stringify({sub:id,exp:Date.now()+8*60*60*1000})).toString("base64url");return payload+"."+createHmac("sha256",env.JWT_SECRET).update(payload).digest("base64url");};
const authenticate=asyncRoute(async(req,res,next)=>{
 const raw=req.header("authorization")?.replace(/^Bearer\s+/i,"");if(!raw)return fail(res,401,"UNAUTHENTICATED","Sign in is required");
 const [payload,signature]=raw.split(".");if(!payload||!signature)return fail(res,401,"INVALID_TOKEN","Access token is invalid");
 const expected=createHmac("sha256",env.JWT_SECRET).update(payload).digest(),actual=Buffer.from(signature,"base64url");
 if(actual.length!==expected.length||!timingSafeEqual(actual,expected))return fail(res,401,"INVALID_TOKEN","Access token is invalid");
 let claims:{sub:string;exp:number};try{claims=JSON.parse(Buffer.from(payload,"base64url").toString()) as {sub:string;exp:number};}catch{return fail(res,401,"INVALID_TOKEN","Access token is invalid");}
 if(!claims.sub||!Number.isFinite(claims.exp)||claims.exp<Date.now())return fail(res,401,"TOKEN_EXPIRED","Access token has expired");
 const user=await User.findOne({_id:claims.sub,active:true}).select("name email organizationId role");if(!user)return fail(res,401,"SESSION_REVOKED","Account is inactive or unavailable");
 req.session={userId:String(user._id),organizationId:String(user.organizationId),role:user.role as Role,name:user.name,email:user.email};next();
});
const permit=(...allowed:Role[])=>(req:AuthRequest,res:Response,next:NextFunction)=>{if(!req.session||!allowed.includes(req.session.role))return fail(res,403,"FORBIDDEN","Your role cannot perform this action");next();};
const recordAudit=async(req:AuthRequest,action:string,resourceType:string,resourceId:mongoose.Types.ObjectId,details:Record<string,unknown>={})=>Audit.create({organizationId:req.session!.organizationId,actorId:req.session!.userId,action,resourceType,resourceId,details});
const pageQuery=z.object({page:z.coerce.number().int().min(1).default(1),limit:z.coerce.number().int().min(1).max(100).default(25),q:z.string().trim().max(100).optional(),status:z.string().optional()});
const duplicate=(error:unknown)=>!!error&&typeof error==="object"&&"code"in error&&(error as {code?:number}).code===11000;
const router=Router();
const supplierTransitions:Record<string,string[]>={pending:["approved","on_hold","blocked"],approved:["on_hold","blocked"],on_hold:["pending","approved","blocked"],blocked:["pending"]};
const facilityTransitions:Record<string,string[]>={active:["suspended","closed"],suspended:["active","closed"],closed:[]};
export const isAllowedSupplierTransition=(from:string,to:string)=>from===to||(supplierTransitions[from]??[]).includes(to);
export const isAllowedFacilityTransition=(from:string,to:string)=>from===to||(facilityTransitions[from]??[]).includes(to);
export const isValidBusinessCode=(value:string)=>/^[A-Za-z0-9_-]{2,20}$/.test(value);

router.post("/auth/register",asyncRoute(async(req,res)=>{
 const parsed=z.object({name:z.string().trim().min(2).max(100),email:z.string().email().max(254),password:z.string().min(10).max(128),organizationName:z.string().trim().min(2).max(120)}).safeParse(req.body);
 if(!parsed.success)return fail(res,400,"VALIDATION_ERROR","Valid name, email, 10+ character password and organization name are required");
 const {name,email,password,organizationName}=parsed.data;
 const org=await Organization.create({name:organizationName,slug:organizationName.toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"")+"-"+randomBytes(3).toString("hex")});
 try{const user=await User.create({name,email:email.toLowerCase(),passwordHash:await hashPassword(password),organizationId:org._id,role:"owner"});await Audit.create({organizationId:org._id,actorId:user._id,action:"organization.created",resourceType:"organization",resourceId:org._id});res.status(201).json({token:signToken(String(user._id)),user:{id:String(user._id),name:user.name,email:user.email,role:user.role},organization:{id:String(org._id),name:org.name}});}
 catch(error){await User.deleteOne({organizationId:org._id});await Organization.deleteOne({_id:org._id});if(duplicate(error))return fail(res,409,"EMAIL_EXISTS","An account with this email already exists");throw error;}
}));
router.post("/auth/login",asyncRoute(async(req,res)=>{
 const parsed=z.object({email:z.string().email(),password:z.string().min(1).max(128)}).safeParse(req.body);if(!parsed.success)return fail(res,400,"VALIDATION_ERROR","Valid email and password are required");
 const user=await User.findOne({email:parsed.data.email.toLowerCase(),active:true});if(!user||!await verifyPassword(parsed.data.password,user.passwordHash))return fail(res,401,"INVALID_CREDENTIALS","Email or password is incorrect");
 const org=await Organization.findById(user.organizationId).select("name slug");if(!org)return fail(res,403,"ORGANIZATION_UNAVAILABLE","Organization is unavailable");
 res.json({token:signToken(String(user._id)),user:{id:String(user._id),name:user.name,email:user.email,role:user.role},organization:{id:String(org._id),name:org.name}});
}));
router.use(authenticate);
router.get("/auth/me",asyncRoute(async(req,res)=>{const org=await Organization.findById(req.session!.organizationId).select("name slug");if(!org)return fail(res,401,"ORGANIZATION_UNAVAILABLE","Organization is unavailable");res.json({user:{id:req.session!.userId,name:req.session!.name,email:req.session!.email,role:req.session!.role},organization:org});}));

const assignableRoles=["admin","quality_manager","facility_manager","auditor","viewer"] as const;
router.get("/members",permit("owner","admin"),asyncRoute(async(req,res)=>{
 const data=await User.find({organizationId:req.session!.organizationId}).select("name email role active createdAt").sort({createdAt:1}).limit(200);
 res.json({data});
}));
router.post("/members",permit("owner","admin"),asyncRoute(async(req,res)=>{
 const parsed=z.object({name:z.string().trim().min(2).max(100),email:z.string().email().max(254),password:z.string().min(10).max(128),role:z.enum(assignableRoles)}).safeParse(req.body);
 if(!parsed.success)return fail(res,400,"VALIDATION_ERROR","Valid member name, email, password and role are required");
 try{const member=await User.create({name:parsed.data.name,email:parsed.data.email.toLowerCase(),passwordHash:await hashPassword(parsed.data.password),organizationId:req.session!.organizationId,role:parsed.data.role});await recordAudit(req,"member.created","member",member._id,{email:member.email,role:member.role});res.status(201).json({data:{id:String(member._id),name:member.name,email:member.email,role:member.role,active:member.active}});}
 catch(error){if(duplicate(error))return fail(res,409,"EMAIL_EXISTS","This email is already registered");throw error;}
}));
router.patch("/members/:id/role",permit("owner","admin"),asyncRoute(async(req,res)=>{
 const parsed=z.object({role:z.enum(assignableRoles)}).safeParse(req.body);if(!parsed.success)return fail(res,400,"VALIDATION_ERROR","Member role is invalid");
 if(!mongoose.isValidObjectId(req.params.id))return fail(res,400,"INVALID_ID","Member identifier is invalid");
 if(req.params.id===req.session!.userId)return fail(res,409,"SELF_ROLE_CHANGE","You cannot change your own role");
 const member=await User.findOne({_id:req.params.id,organizationId:req.session!.organizationId});if(!member)return fail(res,404,"NOT_FOUND","Member not found");
 if(member.role==="owner")return fail(res,409,"OWNER_PROTECTED","The organization owner role cannot be changed");
 const previous=member.role;member.role=parsed.data.role;await member.save();await recordAudit(req,"member.role_changed","member",member._id,{from:previous,to:member.role});res.json({data:{id:String(member._id),name:member.name,email:member.email,role:member.role}});
}));
router.get("/suppliers",asyncRoute(async(req,res)=>{
 const parsed=pageQuery.safeParse(req.query);if(!parsed.success)return fail(res,400,"VALIDATION_ERROR","Pagination or search parameters are invalid");
 const {page,limit,q,status}=parsed.data;const filter:Record<string,unknown>={organizationId:req.session!.organizationId};
 if(status&&["pending","approved","on_hold","blocked"].includes(status))filter.status=status;
 if(q){const pattern=new RegExp(q.replace(/[.*+?^\u007b\u007d()|[\]\\]/g,"\\$&"),"i");filter.$or=[{name:pattern},{code:pattern},{country:pattern}];}
 const [data,total]=await Promise.all([Supplier.find(filter).sort({name:1}).skip((page-1)*limit).limit(limit),Supplier.countDocuments(filter)]);
 res.json({data,meta:{page,limit,total,pages:Math.ceil(total/limit)}});
}));
router.post("/suppliers",permit("owner","admin","quality_manager"),asyncRoute(async(req,res)=>{
 const parsed=z.object({code:z.string().trim().min(2).max(20).regex(/^[A-Za-z0-9_-]+$/),name:z.string().trim().min(2).max(140),category:z.enum(["ingredient","packaging","logistics","cleaning","equipment","other"]),contactName:z.string().trim().min(2).max(100),email:z.string().email().max(254),phone:z.string().trim().max(40).default(""),country:z.string().trim().min(2).max(80),certifications:z.array(z.string().trim().min(2).max(100)).max(20).default([])}).safeParse(req.body);
 if(!parsed.success)return fail(res,400,"VALIDATION_ERROR","Supplier profile fields are invalid");
 try{const supplier=await Supplier.create({...parsed.data,code:parsed.data.code.toUpperCase(),email:parsed.data.email.toLowerCase(),organizationId:req.session!.organizationId});await recordAudit(req,"supplier.created","supplier",supplier._id,{code:supplier.code,name:supplier.name});res.status(201).json({data:supplier});}
 catch(error){if(duplicate(error))return fail(res,409,"SUPPLIER_CODE_EXISTS","A supplier with this code already exists in your organization");throw error;}
}));
router.patch("/suppliers/:id/status",permit("owner","admin","quality_manager"),asyncRoute(async(req,res)=>{
 const parsed=z.object({status:z.enum(["pending","approved","on_hold","blocked"])}).safeParse(req.body);if(!parsed.success)return fail(res,400,"VALIDATION_ERROR","Supplier status is invalid");
 if(!mongoose.isValidObjectId(req.params.id))return fail(res,400,"INVALID_ID","Supplier identifier is invalid");
 const supplier=await Supplier.findOne({_id:req.params.id,organizationId:req.session!.organizationId});if(!supplier)return fail(res,404,"NOT_FOUND","Supplier not found");
 const previous=supplier.status;if(!isAllowedSupplierTransition(previous,parsed.data.status))return fail(res,409,"INVALID_STATUS_TRANSITION","Supplier status transition is not permitted");supplier.status=parsed.data.status;await supplier.save();await recordAudit(req,"supplier.status_changed","supplier",supplier._id,{from:previous,to:supplier.status});res.json({data:supplier});
}));

router.get("/facilities",asyncRoute(async(req,res)=>{
 const parsed=pageQuery.safeParse(req.query);if(!parsed.success)return fail(res,400,"VALIDATION_ERROR","Pagination or search parameters are invalid");
 const {page,limit,q,status}=parsed.data;const filter:Record<string,unknown>={organizationId:req.session!.organizationId};
 if(status&&["active","suspended","closed"].includes(status))filter.status=status;
 if(q){const pattern=new RegExp(q.replace(/[.*+?^\u007b\u007d()|[\]\\]/g,"\\$&"),"i");filter.$or=[{name:pattern},{code:pattern},{city:pattern}];}
 const [data,total]=await Promise.all([Facility.find(filter).sort({name:1}).skip((page-1)*limit).limit(limit),Facility.countDocuments(filter)]);
 res.json({data,meta:{page,limit,total,pages:Math.ceil(total/limit)}});
}));
router.post("/facilities",permit("owner","admin","quality_manager"),asyncRoute(async(req,res)=>{
 const parsed=z.object({code:z.string().trim().min(2).max(20).regex(/^[A-Za-z0-9_-]+$/),name:z.string().trim().min(2).max(140),type:z.enum(["manufacturing","processing","warehouse","distribution","retail","laboratory"]),address:z.string().trim().min(5).max(200),city:z.string().trim().min(2).max(80),region:z.string().trim().min(2).max(80),country:z.string().trim().min(2).max(80),timezone:z.string().trim().min(3).max(80),licenseReference:z.string().trim().max(100).default("")}).safeParse(req.body);
 if(!parsed.success)return fail(res,400,"VALIDATION_ERROR","Facility profile fields are invalid");
 try{const facility=await Facility.create({...parsed.data,code:parsed.data.code.toUpperCase(),organizationId:req.session!.organizationId});await recordAudit(req,"facility.created","facility",facility._id,{code:facility.code,name:facility.name});res.status(201).json({data:facility});}
 catch(error){if(duplicate(error))return fail(res,409,"FACILITY_CODE_EXISTS","A facility with this code already exists in your organization");throw error;}
}));
router.patch("/facilities/:id/status",permit("owner","admin","quality_manager"),asyncRoute(async(req,res)=>{
 const parsed=z.object({status:z.enum(["active","suspended","closed"])}).safeParse(req.body);if(!parsed.success)return fail(res,400,"VALIDATION_ERROR","Facility status is invalid");
 if(!mongoose.isValidObjectId(req.params.id))return fail(res,400,"INVALID_ID","Facility identifier is invalid");
 const facility=await Facility.findOne({_id:req.params.id,organizationId:req.session!.organizationId});if(!facility)return fail(res,404,"NOT_FOUND","Facility not found");
 const previous=facility.status;if(!isAllowedFacilityTransition(previous,parsed.data.status))return fail(res,409,"INVALID_STATUS_TRANSITION","Facility status transition is not permitted");facility.status=parsed.data.status;await facility.save();await recordAudit(req,"facility.status_changed","facility",facility._id,{from:previous,to:facility.status});res.json({data:facility});
}));
router.get("/dashboard",asyncRoute(async(req,res)=>{
 const organizationId=req.session!.organizationId;
 const [suppliers,approvedSuppliers,facilities,activeFacilities,onHoldSuppliers,recentAudit]=await Promise.all([
 Supplier.countDocuments({organizationId}),Supplier.countDocuments({organizationId,status:"approved"}),Facility.countDocuments({organizationId}),Facility.countDocuments({organizationId,status:"active"}),Supplier.countDocuments({organizationId,status:{$in:["on_hold","blocked"]}}),Audit.find({organizationId}).sort({at:-1}).limit(6).select("action resourceType details at")
 ]);
 res.json({metrics:{suppliers,approvedSuppliers,facilities,activeFacilities,onHoldSuppliers},recentActivity:recentAudit});
}));
router.get("/audit",permit("owner","admin","auditor"),asyncRoute(async(req,res)=>{
 const parsed=z.object({page:z.coerce.number().int().min(1).default(1),limit:z.coerce.number().int().min(1).max(100).default(25)}).safeParse(req.query);if(!parsed.success)return fail(res,400,"VALIDATION_ERROR","Pagination is invalid");
 const {page,limit}=parsed.data;const filter={organizationId:req.session!.organizationId};const [data,total]=await Promise.all([Audit.find(filter).sort({at:-1}).skip((page-1)*limit).limit(limit),Audit.countDocuments(filter)]);res.json({data,meta:{page,limit,total,pages:Math.ceil(total/limit)}});
}));
export const foodSafetyRouter=router;

const Product=model("FoodShieldProduct",new Schema({organizationId:{type:Schema.Types.ObjectId,required:true,index:true},code:{type:String,required:true,uppercase:true},name:{type:String,required:true},category:{type:String,enum:["ingredient","finished_good","packaging","other"],required:true},unit:{type:String,required:true},allergens:[{type:String}],shelfLifeDays:{type:Number,required:true,min:1},status:{type:String,enum:["active","discontinued"],default:"active"}},{timestamps:true}).index({organizationId:1,code:1},{unique:true}));
const Lot=model("FoodShieldLot",new Schema({organizationId:{type:Schema.Types.ObjectId,required:true,index:true},lotCode:{type:String,required:true,uppercase:true},productId:{type:Schema.Types.ObjectId,required:true},supplierId:{type:Schema.Types.ObjectId},facilityId:{type:Schema.Types.ObjectId,required:true},supplierBatchCode:{type:String,default:""},manufacturedAt:{type:Date,required:true},expiresAt:{type:Date,required:true},quantity:{type:Number,required:true,min:0},unit:{type:String,required:true},status:{type:String,enum:["quarantined","released","on_hold","recalled","consumed"],default:"quarantined"},createdBy:{type:Schema.Types.ObjectId,required:true}},{timestamps:true}).index({organizationId:1,lotCode:1},{unique:true}).index({organizationId:1,productId:1,expiresAt:1}));
const LotGenealogy=model("FoodShieldLotGenealogy",new Schema({organizationId:{type:Schema.Types.ObjectId,required:true,index:true},inputLotId:{type:Schema.Types.ObjectId,required:true},outputLotId:{type:Schema.Types.ObjectId,required:true},quantityUsed:{type:Number,required:true,min:0},unit:{type:String,required:true},processReference:{type:String,required:true},processedAt:{type:Date,required:true},createdBy:{type:Schema.Types.ObjectId,required:true}},{timestamps:true}).index({organizationId:1,inputLotId:1,outputLotId:1},{unique:true}).index({organizationId:1,outputLotId:1}));
const LotEvent=model("FoodShieldLotEvent",new Schema({organizationId:{type:Schema.Types.ObjectId,required:true,index:true},lotId:{type:Schema.Types.ObjectId,required:true},eventType:{type:String,enum:["received","stored","processed","transferred","dispatched","quarantined","released","recalled"],required:true},facilityId:{type:Schema.Types.ObjectId,required:true},quantity:{type:Number,min:0},reference:{type:String},notes:{type:String},occurredAt:{type:Date,required:true},actorId:{type:Schema.Types.ObjectId,required:true}},{timestamps:true}));
const HaccpPlan=model("FoodShieldHaccpPlan",new Schema({organizationId:{type:Schema.Types.ObjectId,required:true,index:true},facilityId:{type:Schema.Types.ObjectId,required:true},productId:{type:Schema.Types.ObjectId},code:{type:String,required:true,uppercase:true},name:{type:String,required:true},version:{type:Number,required:true},status:{type:String,enum:["active","archived"],default:"active"},ccps:[{key:{type:String,required:true},name:{type:String,required:true},hazard:{type:String,required:true},controlType:{type:String,enum:["temperature","ph","time","visual"],required:true},unit:{type:String,required:true},minValue:{type:Number},maxValue:{type:Number},critical:{type:Boolean,default:true},monitoringFrequencyMinutes:{type:Number,required:true,min:1,max:10080},correctiveAction:{type:String,required:true}}],createdBy:{type:Schema.Types.ObjectId,required:true}},{timestamps:true}).index({organizationId:1,facilityId:1,code:1,version:1},{unique:true}));
const HaccpInspection=model("FoodShieldHaccpInspection",new Schema({organizationId:{type:Schema.Types.ObjectId,required:true,index:true},facilityId:{type:Schema.Types.ObjectId,required:true},lotId:{type:Schema.Types.ObjectId},planId:{type:Schema.Types.ObjectId,required:true},planVersion:{type:Number,required:true},scheduledAt:{type:Date},status:{type:String,enum:["scheduled","completed"],default:"scheduled"},answers:[{ccpKey:{type:String,required:true},result:{type:String,enum:["compliant","non_compliant","not_applicable"],required:true},value:{type:Number},notes:{type:String},evidenceReference:{type:String}}],compliancePercent:{type:Number,min:0,max:100},failedCount:{type:Number},criticalFailures:{type:Number},inspectorId:{type:Schema.Types.ObjectId},completedAt:{type:Date},createdBy:{type:Schema.Types.ObjectId,required:true}},{timestamps:true}).index({organizationId:1,facilityId:1,status:1,createdAt:-1}));
const Nonconformance=model("FoodShieldNonconformance",new Schema({organizationId:{type:Schema.Types.ObjectId,required:true,index:true},facilityId:{type:Schema.Types.ObjectId,required:true},lotId:{type:Schema.Types.ObjectId},inspectionId:{type:Schema.Types.ObjectId},temperatureReadingId:{type:Schema.Types.ObjectId},labResultId:{type:Schema.Types.ObjectId},controlKey:{type:String},title:{type:String,required:true},severity:{type:String,enum:["low","high","critical"],required:true},description:{type:String,required:true},status:{type:String,enum:["open","contained","resolved"],default:"open"},createdBy:{type:Schema.Types.ObjectId,required:true}},{timestamps:true}).index({organizationId:1,status:1,severity:1,createdAt:-1}));
const TemperatureReading=model("FoodShieldTemperatureReading",new Schema({organizationId:{type:Schema.Types.ObjectId,required:true,index:true},facilityId:{type:Schema.Types.ObjectId,required:true},lotId:{type:Schema.Types.ObjectId,required:true},planId:{type:Schema.Types.ObjectId,required:true},planVersion:{type:Number,required:true},ccpKey:{type:String,required:true},measuredValue:{type:Number,required:true},unit:{type:String,required:true},measuredAt:{type:Date,required:true},result:{type:String,enum:["compliant","non_compliant"],required:true},evidenceReference:{type:String},recordedBy:{type:Schema.Types.ObjectId,required:true}},{timestamps:true}).index({organizationId:1,lotId:1,measuredAt:-1}));
const LabResult=model("FoodShieldLabResult",new Schema({organizationId:{type:Schema.Types.ObjectId,required:true,index:true},facilityId:{type:Schema.Types.ObjectId,required:true},lotId:{type:Schema.Types.ObjectId,required:true},labName:{type:String,required:true},sampleReference:{type:String,required:true},analyte:{type:String,required:true},measuredValue:{type:Number,required:true},unit:{type:String,required:true},specMin:{type:Number},specMax:{type:Number},sampledAt:{type:Date,required:true},reportedAt:{type:Date,required:true},outcome:{type:String,enum:["pass","fail"],required:true},reportReference:{type:String,required:true},recordedBy:{type:Schema.Types.ObjectId,required:true}},{timestamps:true}).index({organizationId:1,lotId:1,reportedAt:-1}));

const evidenceRef=z.string().trim().min(8).max(500).regex(/^(vault|s3|gs):\/\/[A-Za-z0-9._/-]+$/);
router.get("/products",asyncRoute(async(req,res)=>{const data=await Product.find({organizationId:req.session!.organizationId}).sort({name:1}).limit(300);res.json({data});}));
router.post("/products",permit("owner","admin","quality_manager"),asyncRoute(async(req,res)=>{const parsed=z.object({code:z.string().trim().min(2).max(24).regex(/^[A-Za-z0-9_-]+$/),name:z.string().trim().min(2).max(160),category:z.enum(["ingredient","finished_good","packaging","other"]),unit:z.string().trim().min(1).max(24),allergens:z.array(z.string().trim().min(2).max(80)).max(30).default([]),shelfLifeDays:z.number().int().min(1).max(3650)}).safeParse(req.body);if(!parsed.success)return fail(res,400,"VALIDATION_ERROR","Product master details are invalid");try{const product=await Product.create({...parsed.data,code:parsed.data.code.toUpperCase(),organizationId:req.session!.organizationId});await recordAudit(req,"product.created","product",product._id,{code:product.code,name:product.name});res.status(201).json({data:product});}catch(error){if(duplicate(error))return fail(res,409,"PRODUCT_CODE_EXISTS","Product code already exists in this organization");throw error;}}));
router.get("/lots",asyncRoute(async(req,res)=>{const filter:Record<string,unknown>={organizationId:req.session!.organizationId};if(typeof req.query.status==="string"&&["quarantined","released","on_hold","recalled","consumed"].includes(req.query.status))filter.status=req.query.status;if(typeof req.query.productId==="string"&&mongoose.isValidObjectId(req.query.productId))filter.productId=req.query.productId;const data=await Lot.find(filter).sort({manufacturedAt:-1}).limit(300).populate("productId","code name category allergens").populate("supplierId","code name").populate("facilityId","code name");res.json({data});}));
router.post("/lots",permit("owner","admin","quality_manager","facility_manager"),asyncRoute(async(req,res)=>{const parsed=z.object({lotCode:z.string().trim().min(2).max(40).regex(/^[A-Za-z0-9_-]+$/),productId:z.string().regex(/^[a-f\\d]{24}$/i),supplierId:z.string().regex(/^[a-f\\d]{24}$/i).optional(),facilityId:z.string().regex(/^[a-f\\d]{24}$/i),supplierBatchCode:z.string().trim().max(80).default(""),manufacturedAt:z.coerce.date(),expiresAt:z.coerce.date(),quantity:z.number().positive().max(1000000000),unit:z.string().trim().min(1).max(24)}).safeParse(req.body);if(!parsed.success||parsed.data.expiresAt<=parsed.data.manufacturedAt)return fail(res,400,"VALIDATION_ERROR","Lot details and shelf-life dates are invalid");const [product,facility,supplier]=await Promise.all([Product.findOne({_id:parsed.data.productId,organizationId:req.session!.organizationId,status:"active"}),Facility.findOne({_id:parsed.data.facilityId,organizationId:req.session!.organizationId,status:"active"}),parsed.data.supplierId?Supplier.findOne({_id:parsed.data.supplierId,organizationId:req.session!.organizationId,status:"approved"}):Promise.resolve(null)]);if(!product)return fail(res,404,"ACTIVE_PRODUCT_NOT_FOUND","Active product not found");if(!facility)return fail(res,404,"ACTIVE_FACILITY_NOT_FOUND","Active facility not found");if(parsed.data.supplierId&&!supplier)return fail(res,400,"APPROVED_SUPPLIER_REQUIRED","Supplier must be approved in this organization");try{const lot=await Lot.create({...parsed.data,lotCode:parsed.data.lotCode.toUpperCase(),organizationId:req.session!.organizationId,status:"quarantined",createdBy:req.session!.userId});await LotEvent.create({organizationId:req.session!.organizationId,lotId:lot._id,eventType:"received",facilityId:facility._id,quantity:lot.quantity,reference:parsed.data.supplierBatchCode,occurredAt:parsed.data.manufacturedAt,actorId:req.session!.userId});await recordAudit(req,"lot.created","lot",lot._id,{lotCode:lot.lotCode,productId:product._id});res.status(201).json({data:lot});}catch(error){if(duplicate(error))return fail(res,409,"LOT_CODE_EXISTS","Lot code already exists in this organization");throw error;}}));
router.patch("/lots/:id/status",permit("owner","admin","quality_manager"),asyncRoute(async(req,res)=>{const parsed=z.object({status:z.enum(["released","on_hold","recalled","consumed"]),notes:z.string().trim().max(1000).default("")}).safeParse(req.body);if(!parsed.success)return fail(res,400,"VALIDATION_ERROR","Lot status update is invalid");const lot=await Lot.findOne({_id:req.params.id,organizationId:req.session!.organizationId});if(!lot)return fail(res,404,"LOT_NOT_FOUND","Lot not found");if(!canTransitionLot(lot.status,parsed.data.status))return fail(res,409,"INVALID_LOT_TRANSITION","Lot lifecycle transition is not allowed");if(parsed.data.status==="consumed"){const consumed=await LotGenealogy.aggregate([{$match:{organizationId:new mongoose.Types.ObjectId(req.session!.organizationId),inputLotId:lot._id}},{$group:{_id:null,total:{$sum:"$quantityUsed"}}}]);if((consumed[0]?.total??0)<lot.quantity)return fail(res,409,"LOT_NOT_FULLY_CONSUMED","A lot can only be marked consumed after its full quantity is allocated to downstream lots");}lot.status=parsed.data.status;await lot.save();const eventType=parsed.data.status==="on_hold"||parsed.data.status==="recalled"?"quarantined":parsed.data.status==="released"?"released":"processed";await LotEvent.create({organizationId:req.session!.organizationId,lotId:lot._id,eventType,facilityId:lot.facilityId,quantity:lot.quantity,notes:parsed.data.notes,occurredAt:new Date(),actorId:req.session!.userId});await recordAudit(req,"lot.status_changed","lot",lot._id,{status:lot.status,notes:parsed.data.notes});res.json({data:lot});}));
router.post("/lots/:id/genealogy",permit("owner","admin","quality_manager","facility_manager"),asyncRoute(async(req,res)=>{const parsed=z.object({inputLotId:z.string().regex(/^[a-f\\d]{24}$/i),quantityUsed:z.number().positive().max(1000000000),unit:z.string().trim().min(1).max(24),processReference:z.string().trim().min(3).max(120),processedAt:z.coerce.date()}).safeParse(req.body);if(!parsed.success)return fail(res,400,"VALIDATION_ERROR","Lot genealogy details are invalid");const [output,input]=await Promise.all([Lot.findOne({_id:req.params.id,organizationId:req.session!.organizationId}),Lot.findOne({_id:parsed.data.inputLotId,organizationId:req.session!.organizationId})]);if(!output||!input)return fail(res,404,"LOT_NOT_FOUND","Input or output lot not found");if(String(output._id)===String(input._id))return fail(res,400,"LOT_CYCLE","A lot cannot consume itself");if(input.status!=="released")return fail(res,409,"INPUT_LOT_NOT_RELEASED","Input lot must be released before processing");if(output.status!=="quarantined")return fail(res,409,"OUTPUT_LOT_NOT_QUARANTINED","Output lot must remain quarantined during processing");if(input.unit!==parsed.data.unit||output.unit!==parsed.data.unit)return fail(res,400,"LOT_UNIT_MISMATCH","Input, output and genealogy quantities must use the same unit");const existing=await LotGenealogy.find({organizationId:req.session!.organizationId}).select("inputLotId outputLotId").lean();const edges=existing.map((edge:any)=>({inputLotId:String(edge.inputLotId),outputLotId:String(edge.outputLotId)}));if(wouldCreateLotCycle(edges,String(input._id),String(output._id)))return fail(res,409,"LOT_CYCLE","This genealogy link would create a traceability cycle");const consumed=await LotGenealogy.aggregate([{$match:{organizationId:new mongoose.Types.ObjectId(req.session!.organizationId),inputLotId:input._id}},{$group:{_id:null,total:{$sum:"$quantityUsed"}}}]);const remaining=input.quantity-(consumed[0]?.total??0);if(parsed.data.quantityUsed>remaining)return fail(res,409,"INSUFFICIENT_LOT_QUANTITY","Genealogy quantity exceeds the unconsumed input lot balance");const link=await LotGenealogy.create({...parsed.data,organizationId:req.session!.organizationId,inputLotId:input._id,outputLotId:output._id,createdBy:req.session!.userId});await LotEvent.create({organizationId:req.session!.organizationId,lotId:input._id,eventType:"processed",facilityId:input.facilityId,quantity:parsed.data.quantityUsed,reference:parsed.data.processReference,occurredAt:parsed.data.processedAt,actorId:req.session!.userId});await recordAudit(req,"lot.genealogy_linked","lot_genealogy",link._id,{inputLotId:input._id,outputLotId:output._id,quantityUsed:link.quantityUsed});res.status(201).json({data:link});}));
router.get("/lots/:id/traceability",asyncRoute(async(req,res)=>{const lot=await Lot.findOne({_id:req.params.id,organizationId:req.session!.organizationId}).populate("productId","code name allergens").populate("facilityId","code name");if(!lot)return fail(res,404,"LOT_NOT_FOUND","Lot not found");const links=await LotGenealogy.find({organizationId:req.session!.organizationId}).limit(500).lean();const upstream=new Set<string>([String(lot._id)]),downstream=new Set<string>([String(lot._id)]);let changed=true;while(changed){changed=false;for(const edge of links){const input=String(edge.inputLotId),output=String(edge.outputLotId);if(downstream.has(input)&&!downstream.has(output)){downstream.add(output);changed=true;}if(upstream.has(output)&&!upstream.has(input)){upstream.add(input);changed=true;}}}const ids=[...new Set([...upstream,...downstream])];const [lots,events]=await Promise.all([Lot.find({_id:{$in:ids},organizationId:req.session!.organizationId}).populate("productId","code name").populate("facilityId","code name"),LotEvent.find({organizationId:req.session!.organizationId,lotId:{$in:ids}}).sort({occurredAt:1}).populate("facilityId","code name")]);res.json({data:{rootLotId:lot._id,upstreamLotIds:[...upstream].filter(id=>id!==String(lot._id)),downstreamLotIds:[...downstream].filter(id=>id!==String(lot._id)),lots,links,events}});}));
router.post("/lots/:id/events",permit("owner","admin","quality_manager","facility_manager"),asyncRoute(async(req,res)=>{const parsed=z.object({eventType:z.enum(["stored","transferred","dispatched"]),facilityId:z.string().regex(/^[a-f\\d]{24}$/i),quantity:z.number().positive().optional(),reference:z.string().trim().max(120).optional(),notes:z.string().trim().max(1000).optional(),occurredAt:z.coerce.date()}).safeParse(req.body);if(!parsed.success)return fail(res,400,"VALIDATION_ERROR","Lot event details are invalid");const lot=await Lot.findOne({_id:req.params.id,organizationId:req.session!.organizationId,status:"released"});if(!lot)return fail(res,404,"RELEASED_LOT_NOT_FOUND","Released lot not found");const facility=await Facility.findOne({_id:parsed.data.facilityId,organizationId:req.session!.organizationId,status:"active"});if(!facility)return fail(res,404,"ACTIVE_FACILITY_NOT_FOUND","Active facility not found");const event=await LotEvent.create({...parsed.data,organizationId:req.session!.organizationId,lotId:lot._id,actorId:req.session!.userId});await recordAudit(req,"lot.event_recorded","lot_event",event._id,{eventType:event.eventType,lotId:lot._id});res.status(201).json({data:event});}));

const ccpSchema=z.object({key:z.string().trim().min(2).max(40).regex(/^[A-Za-z0-9_-]+$/),name:z.string().trim().min(3).max(120),hazard:z.string().trim().min(3).max(300),controlType:z.enum(["temperature","ph","time","visual"]),unit:z.string().trim().min(1).max(20),minValue:z.number().optional(),maxValue:z.number().optional(),critical:z.boolean().default(true),monitoringFrequencyMinutes:z.number().int().min(1).max(10080),correctiveAction:z.string().trim().min(5).max(1000)});
router.get("/haccp-plans",asyncRoute(async(req,res)=>{const filter:Record<string,unknown>={organizationId:req.session!.organizationId};if(typeof req.query.facilityId==="string"&&mongoose.isValidObjectId(req.query.facilityId))filter.facilityId=req.query.facilityId;const data=await HaccpPlan.find(filter).sort({code:1,version:-1}).limit(300).populate("facilityId","code name").populate("productId","code name");res.json({data});}));
router.post("/haccp-plans",permit("owner","admin","quality_manager"),asyncRoute(async(req,res)=>{const parsed=z.object({facilityId:z.string().regex(/^[a-f\\d]{24}$/i),productId:z.string().regex(/^[a-f\\d]{24}$/i).optional(),code:z.string().trim().min(2).max(32).regex(/^[A-Za-z0-9_-]+$/),name:z.string().trim().min(3).max(160),ccps:z.array(ccpSchema).min(1).max(50)}).safeParse(req.body);if(!parsed.success||new Set(parsed.data.ccps.map(x=>x.key)).size!==parsed.data.ccps.length||parsed.data.ccps.some(x=>(x.minValue!==undefined&&x.maxValue!==undefined&&x.minValue>x.maxValue)||(["temperature","ph","time"].includes(x.controlType)&&x.minValue===undefined&&x.maxValue===undefined)))return fail(res,400,"VALIDATION_ERROR","HACCP plan control points or limits are invalid");const facility=await Facility.findOne({_id:parsed.data.facilityId,organizationId:req.session!.organizationId,status:"active"});if(!facility)return fail(res,404,"ACTIVE_FACILITY_NOT_FOUND","Active facility not found");if(parsed.data.productId&&!await Product.findOne({_id:parsed.data.productId,organizationId:req.session!.organizationId,status:"active"}))return fail(res,404,"ACTIVE_PRODUCT_NOT_FOUND","Active product not found");const previous=await HaccpPlan.find({organizationId:req.session!.organizationId,facilityId:facility._id,code:parsed.data.code.toUpperCase()}).sort({version:-1}).limit(1);const plan=await HaccpPlan.create({...parsed.data,code:parsed.data.code.toUpperCase(),organizationId:req.session!.organizationId,version:(previous[0]?.version||0)+1,createdBy:req.session!.userId});await recordAudit(req,"haccp_plan.created","haccp_plan",plan._id,{code:plan.code,version:plan.version});res.status(201).json({data:plan});}));
router.post("/facilities/:id/haccp-inspections",permit("owner","admin","quality_manager","facility_manager"),asyncRoute(async(req,res)=>{const parsed=z.object({planId:z.string().regex(/^[a-f\\d]{24}$/i),lotId:z.string().regex(/^[a-f\\d]{24}$/i).optional(),scheduledAt:z.coerce.date().optional()}).safeParse(req.body);if(!parsed.success)return fail(res,400,"VALIDATION_ERROR","HACCP plan details are invalid");const facility=await Facility.findOne({_id:req.params.id,organizationId:req.session!.organizationId,status:"active"});if(!facility)return fail(res,404,"ACTIVE_FACILITY_NOT_FOUND","Active facility not found");const plan=await HaccpPlan.findOne({_id:parsed.data.planId,organizationId:req.session!.organizationId,facilityId:facility._id,status:"active"});if(!plan)return fail(res,404,"ACTIVE_HACCP_PLAN_NOT_FOUND","Active HACCP plan for this facility not found");if(parsed.data.lotId&&!await Lot.findOne({_id:parsed.data.lotId,organizationId:req.session!.organizationId,facilityId:facility._id}))return fail(res,404,"LOT_NOT_FOUND","Inspection lot must belong to this facility");const inspection=await HaccpInspection.create({organizationId:req.session!.organizationId,facilityId:facility._id,lotId:parsed.data.lotId,planId:plan._id,planVersion:plan.version,scheduledAt:parsed.data.scheduledAt,createdBy:req.session!.userId});await recordAudit(req,"haccp_inspection.scheduled","haccp_inspection",inspection._id,{planId:plan._id,planVersion:plan.version});res.status(201).json({data:inspection});}));
router.get("/haccp-inspections",asyncRoute(async(req,res)=>{const filter:Record<string,unknown>={organizationId:req.session!.organizationId};if(typeof req.query.facilityId==="string"&&mongoose.isValidObjectId(req.query.facilityId))filter.facilityId=req.query.facilityId;if(typeof req.query.status==="string"&&["scheduled","completed"].includes(req.query.status))filter.status=req.query.status;const data=await HaccpInspection.find(filter).sort({createdAt:-1}).limit(300).populate("facilityId","code name").populate("lotId","lotCode status").populate("planId","code name version");res.json({data});}));
router.post("/haccp-inspections/:id/submit",permit("owner","admin","quality_manager","facility_manager"),asyncRoute(async(req,res)=>{const parsed=z.object({answers:z.array(z.object({ccpKey:z.string().trim().min(2).max(40),value:z.number().optional(),response:z.enum(["compliant","non_compliant","not_applicable"]).optional(),notes:z.string().trim().max(1000).optional(),evidenceReference:evidenceRef.optional()})).min(1).max(50)}).safeParse(req.body);if(!parsed.success)return fail(res,400,"VALIDATION_ERROR","HACCP observations or evidence references are invalid");const inspection=await HaccpInspection.findOne({_id:req.params.id,organizationId:req.session!.organizationId,status:"scheduled"});if(!inspection)return fail(res,404,"SCHEDULED_INSPECTION_NOT_FOUND","Scheduled HACCP inspection not found");const plan=await HaccpPlan.findOne({_id:inspection.planId,organizationId:req.session!.organizationId,version:inspection.planVersion});if(!plan)return fail(res,409,"HACCP_PLAN_VERSION_UNAVAILABLE","Inspection plan version is unavailable");let result;try{result=evaluateInspection(plan.ccps,parsed.data.answers);}catch(error){return fail(res,400,"INVALID_HACCP_OBSERVATIONS",error instanceof Error?error.message:"HACCP observations are invalid");}const questionMap=new Map(plan.ccps.map((point:any)=>[point.key,point]));inspection.answers=parsed.data.answers.map(answer=>({ccpKey:answer.ccpKey,result:result.answers.find(x=>x.ccpKey===answer.ccpKey)!.result,value:answer.value,notes:answer.notes,evidenceReference:answer.evidenceReference}));inspection.compliancePercent=result.compliancePercent;inspection.failedCount=result.failedCount;inspection.criticalFailures=result.criticalFailures;inspection.status="completed";inspection.completedAt=new Date();inspection.inspectorId=req.session!.userId;await inspection.save();const failed=inspection.answers.filter((answer:any)=>answer.result==="non_compliant");if(failed.length){await Nonconformance.insertMany(failed.map((answer:any)=>{const point=questionMap.get(answer.ccpKey) as any;return {organizationId:req.session!.organizationId,facilityId:inspection.facilityId,lotId:inspection.lotId,inspectionId:inspection._id,controlKey:answer.ccpKey,title:point.name,severity:point.critical?"critical":"high",description:point.correctiveAction,createdBy:req.session!.userId};}));}if(result.criticalFailures>0&&inspection.lotId){const lot=await Lot.findOne({_id:inspection.lotId,organizationId:req.session!.organizationId});if(lot&&["released","quarantined"].includes(lot.status)){lot.status="on_hold";await lot.save();await LotEvent.create({organizationId:req.session!.organizationId,lotId:lot._id,eventType:"quarantined",facilityId:lot.facilityId,quantity:lot.quantity,notes:"Automatic hold from failed critical HACCP control",occurredAt:new Date(),actorId:req.session!.userId});}}await recordAudit(req,"haccp_inspection.completed","haccp_inspection",inspection._id,{compliancePercent:result.compliancePercent,failedCount:result.failedCount,criticalFailures:result.criticalFailures});res.json({data:inspection,summary:{compliancePercent:result.compliancePercent,failedCount:result.failedCount,criticalFailures:result.criticalFailures,nonconformancesCreated:failed.length}});}));
router.get("/nonconformances",asyncRoute(async(req,res)=>{const filter:Record<string,unknown>={organizationId:req.session!.organizationId};if(typeof req.query.status==="string"&&["open","contained","resolved"].includes(req.query.status))filter.status=req.query.status;const data=await Nonconformance.find(filter).sort({createdAt:-1}).limit(300).populate("facilityId","code name").populate("lotId","lotCode status");res.json({data});}));
router.post("/lots/:id/temperature-readings",permit("owner","admin","quality_manager","facility_manager"),asyncRoute(async(req,res)=>{const parsed=z.object({planId:z.string().regex(/^[a-f\\d]{24}$/i),ccpKey:z.string().trim().min(2).max(40),measuredValue:z.number(),measuredAt:z.coerce.date(),evidenceReference:evidenceRef.optional()}).safeParse(req.body);if(!parsed.success)return fail(res,400,"VALIDATION_ERROR","Temperature reading details are invalid");const lot=await Lot.findOne({_id:req.params.id,organizationId:req.session!.organizationId});if(!lot)return fail(res,404,"LOT_NOT_FOUND","Lot not found");const plan=await HaccpPlan.findOne({_id:parsed.data.planId,organizationId:req.session!.organizationId,facilityId:lot.facilityId,status:"active"});if(!plan)return fail(res,404,"ACTIVE_HACCP_PLAN_NOT_FOUND","Active HACCP plan for this facility not found");const point=plan.ccps.find((item:any)=>item.key===parsed.data.ccpKey&&item.controlType==="temperature");if(!point)return fail(res,400,"TEMPERATURE_CCP_REQUIRED","Selected plan control point is not a temperature CCP");const result=evaluateControlPoint(point, {ccpKey:point.key,value:parsed.data.measuredValue});const reading=await TemperatureReading.create({organizationId:req.session!.organizationId,facilityId:lot.facilityId,lotId:lot._id,planId:plan._id,planVersion:plan.version,ccpKey:point.key,measuredValue:parsed.data.measuredValue,unit:point.unit,measuredAt:parsed.data.measuredAt,result,evidenceReference:parsed.data.evidenceReference,recordedBy:req.session!.userId});if(result==="non_compliant"){const nc=await Nonconformance.create({organizationId:req.session!.organizationId,facilityId:lot.facilityId,lotId:lot._id,temperatureReadingId:reading._id,controlKey:point.key,title:point.name,severity:point.critical?"critical":"high",description:point.correctiveAction,createdBy:req.session!.userId});if(lot.status==="released"||lot.status==="quarantined"){lot.status="on_hold";await lot.save();await LotEvent.create({organizationId:req.session!.organizationId,lotId:lot._id,eventType:"quarantined",facilityId:lot.facilityId,quantity:lot.quantity,notes:"Automatic hold from out-of-range temperature reading",occurredAt:new Date(),actorId:req.session!.userId});}await recordAudit(req,"temperature.non_compliant","temperature_reading",reading._id,{nonconformanceId:nc._id,measuredValue:reading.measuredValue,unit:reading.unit});}else await recordAudit(req,"temperature.recorded","temperature_reading",reading._id,{result,measuredValue:reading.measuredValue,unit:reading.unit});res.status(201).json({data:reading});}));
router.get("/lots/:id/temperature-readings",asyncRoute(async(req,res)=>{const lot=await Lot.findOne({_id:req.params.id,organizationId:req.session!.organizationId});if(!lot)return fail(res,404,"LOT_NOT_FOUND","Lot not found");const data=await TemperatureReading.find({organizationId:req.session!.organizationId,lotId:lot._id}).sort({measuredAt:-1}).limit(300);res.json({data});}));
router.post("/lots/:id/lab-results",permit("owner","admin","quality_manager"),asyncRoute(async(req,res)=>{const parsed=z.object({labName:z.string().trim().min(2).max(160),sampleReference:z.string().trim().min(3).max(100),analyte:z.string().trim().min(2).max(120),measuredValue:z.number(),unit:z.string().trim().min(1).max(24),specMin:z.number().optional(),specMax:z.number().optional(),sampledAt:z.coerce.date(),reportedAt:z.coerce.date(),reportReference:evidenceRef}).safeParse(req.body);if(!parsed.success||(parsed.data.specMin!==undefined&&parsed.data.specMax!==undefined&&parsed.data.specMin>parsed.data.specMax)||parsed.data.reportedAt<parsed.data.sampledAt)return fail(res,400,"VALIDATION_ERROR","Laboratory result values, specifications or dates are invalid");const lot=await Lot.findOne({_id:req.params.id,organizationId:req.session!.organizationId});if(!lot)return fail(res,404,"LOT_NOT_FOUND","Lot not found");if(parsed.data.specMin===undefined&&parsed.data.specMax===undefined)return fail(res,400,"SPECIFICATION_REQUIRED","At least one laboratory specification limit is required");const outcome=(parsed.data.specMin!==undefined&&parsed.data.measuredValue<parsed.data.specMin)||(parsed.data.specMax!==undefined&&parsed.data.measuredValue>parsed.data.specMax)?"fail":"pass";const result=await LabResult.create({...parsed.data,organizationId:req.session!.organizationId,facilityId:lot.facilityId,lotId:lot._id,outcome,recordedBy:req.session!.userId});if(outcome==="fail"){const nc=await Nonconformance.create({organizationId:req.session!.organizationId,facilityId:lot.facilityId,lotId:lot._id,labResultId:result._id,title:parsed.data.analyte,severity:"critical",description:"Laboratory result is outside the submitted specification range",createdBy:req.session!.userId});if(["released","quarantined"].includes(lot.status)){lot.status="on_hold";await lot.save();await LotEvent.create({organizationId:req.session!.organizationId,lotId:lot._id,eventType:"quarantined",facilityId:lot.facilityId,quantity:lot.quantity,notes:"Automatic hold from failed laboratory result",occurredAt:new Date(),actorId:req.session!.userId});}await recordAudit(req,"laboratory.result_failed","lab_result",result._id,{nonconformanceId:nc._id,analyte:result.analyte});}else await recordAudit(req,"laboratory.result_passed","lab_result",result._id,{analyte:result.analyte});res.status(201).json({data:result});}));
router.get("/lots/:id/lab-results",asyncRoute(async(req,res)=>{const lot=await Lot.findOne({_id:req.params.id,organizationId:req.session!.organizationId});if(!lot)return fail(res,404,"LOT_NOT_FOUND","Lot not found");const data=await LabResult.find({organizationId:req.session!.organizationId,lotId:lot._id}).sort({reportedAt:-1}).limit(200);res.json({data});}));
router.get("/food-safety/metrics",asyncRoute(async(req,res)=>{const org=req.session!.organizationId;const [products,lots,quarantined,onHold,recalled,plans,inspections,failedTemperature,failedLab,openNonconformances]=await Promise.all([Product.countDocuments({organizationId:org,status:"active"}),Lot.countDocuments({organizationId:org}),Lot.countDocuments({organizationId:org,status:"quarantined"}),Lot.countDocuments({organizationId:org,status:"on_hold"}),Lot.countDocuments({organizationId:org,status:"recalled"}),HaccpPlan.countDocuments({organizationId:org,status:"active"}),HaccpInspection.countDocuments({organizationId:org,status:"completed"}),TemperatureReading.countDocuments({organizationId:org,result:"non_compliant"}),LabResult.countDocuments({organizationId:org,outcome:"fail"}),Nonconformance.countDocuments({organizationId:org,status:{$in:["open","contained"]}})]);res.json({data:{products,lots,quarantined,onHold,recalled,activeHaccpPlans:plans,completedInspections:inspections,failedTemperatureReadings:failedTemperature,failedLabResults:failedLab,openNonconformances}});}));


const CorrectiveAction=model("FoodShieldCorrectiveAction",new Schema({organizationId:{type:Schema.Types.ObjectId,required:true,index:true,immutable:true},nonconformanceId:{type:Schema.Types.ObjectId,required:true,index:true},title:{type:String,required:true,trim:true},rootCause:{type:String,required:true,trim:true},actionPlan:{type:String,required:true,trim:true},ownerId:{type:Schema.Types.ObjectId,required:true},dueAt:{type:Date,required:true},status:{type:String,enum:["planned","in_progress","pending_verification","verified","rejected"],default:"planned"},verificationNotes:{type:String,default:""},evidenceReference:{type:String},verifiedBy:{type:Schema.Types.ObjectId},verifiedAt:{type:Date},createdBy:{type:Schema.Types.ObjectId,required:true,immutable:true}},{timestamps:true}).index({organizationId:1,status:1,dueAt:1}));
const RecallCase=model("FoodShieldRecallCase",new Schema({organizationId:{type:Schema.Types.ObjectId,required:true,index:true,immutable:true},code:{type:String,required:true,uppercase:true},title:{type:String,required:true,trim:true},reason:{type:String,required:true,trim:true},severity:{type:String,enum:["low","high","critical"],required:true},initiatingLotId:{type:Schema.Types.ObjectId,required:true},scopeLotIds:[{type:Schema.Types.ObjectId}],affectedQuantity:{type:Number,required:true,min:0},status:{type:String,enum:["draft","assessing","approved","active","closed","withdrawn"],default:"draft"},scopeCalculatedAt:{type:Date,required:true},decisionNotes:{type:String,default:""},approvedBy:{type:Schema.Types.ObjectId},approvedAt:{type:Date},activatedAt:{type:Date},closedAt:{type:Date},createdBy:{type:Schema.Types.ObjectId,required:true,immutable:true}},{timestamps:true}).index({organizationId:1,code:1},{unique:true}).index({organizationId:1,status:1,createdAt:-1}));
const RecallEvent=model("FoodShieldRecallEvent",new Schema({organizationId:{type:Schema.Types.ObjectId,required:true,index:true,immutable:true},recallId:{type:Schema.Types.ObjectId,required:true,immutable:true},action:{type:String,required:true,immutable:true},fromStatus:{type:String,immutable:true},toStatus:{type:String,required:true,immutable:true},actorId:{type:Schema.Types.ObjectId,required:true,immutable:true},notes:{type:String,default:"",immutable:true},at:{type:Date,default:Date.now,immutable:true}},{versionKey:false,strict:true}));

const actionTransitions:Record<string,string[]>={planned:["in_progress"],in_progress:["pending_verification"],pending_verification:["verified","rejected"],rejected:["in_progress"],verified:[]};
router.get("/quality/risk-register",asyncRoute(async(req,res)=>{
 const organizationId=req.session!.organizationId;
 const records=await Nonconformance.find({organizationId,status:{$in:["open","contained"]}}).sort({createdAt:-1}).limit(300).populate("facilityId","code name").populate("lotId","lotCode status").lean();
 const actions=await CorrectiveAction.find({organizationId}).sort({createdAt:-1}).limit(500).lean();
 const data=records.map((record:any)=>{const action=actions.find((item:any)=>String(item.nonconformanceId)===String(record._id));const risk=scoreNonconformanceRisk({severity:record.severity,status:record.status,dueAt:action?.dueAt});return {...record,riskScore:risk.score,riskBand:risk.band,correctiveAction:action??null};});
 res.json({data});
}));
router.get("/corrective-actions",asyncRoute(async(req,res)=>{
 const filter:Record<string,unknown>={organizationId:req.session!.organizationId};
 if(typeof req.query.status==="string"&&["planned","in_progress","pending_verification","verified","rejected"].includes(req.query.status))filter.status=req.query.status;
 const data=await CorrectiveAction.find(filter).sort({dueAt:1}).limit(300).populate("nonconformanceId","title severity status").populate("ownerId","name email");
 res.json({data});
}));
router.post("/nonconformances/:id/corrective-actions",permit("owner","admin","quality_manager","facility_manager"),asyncRoute(async(req,res)=>{
 const parsed=z.object({title:z.string().trim().min(4).max(160),rootCause:z.string().trim().min(10).max(2000),actionPlan:z.string().trim().min(10).max(3000),ownerId:z.string().regex(/^[a-f\\d]{24}$/i),dueAt:z.coerce.date(),evidenceReference:evidenceRef.optional()}).safeParse(req.body);
 if(!parsed.success)return fail(res,400,"VALIDATION_ERROR","Corrective action details or evidence reference are invalid");
 const issue=await Nonconformance.findOne({_id:req.params.id,organizationId:req.session!.organizationId});
 if(!issue)return fail(res,404,"NONCONFORMANCE_NOT_FOUND","Nonconformance not found");
 const owner=await User.findOne({_id:parsed.data.ownerId,organizationId:req.session!.organizationId,active:true});
 if(!owner)return fail(res,404,"ACTIVE_ORGANIZATION_MEMBER_NOT_FOUND","Corrective action owner must be an active member of this organization");
 const existing=await CorrectiveAction.findOne({organizationId:req.session!.organizationId,nonconformanceId:issue._id,status:{$in:["planned","in_progress","pending_verification"]}});
 if(existing)return fail(res,409,"ACTIVE_CORRECTIVE_ACTION_EXISTS","This nonconformance already has an active corrective action");
 const action=await CorrectiveAction.create({...parsed.data,organizationId:req.session!.organizationId,nonconformanceId:issue._id,createdBy:req.session!.userId});
 await recordAudit(req,"corrective_action.created","corrective_action",action._id,{nonconformanceId:issue._id,ownerId:owner._id,dueAt:action.dueAt});
 res.status(201).json({data:action});
}));
router.patch("/corrective-actions/:id",permit("owner","admin","quality_manager","facility_manager"),asyncRoute(async(req,res)=>{
 const parsed=z.object({status:z.enum(["in_progress","pending_verification","verified","rejected"]),verificationNotes:z.string().trim().max(2000).optional(),evidenceReference:evidenceRef.optional()}).safeParse(req.body);
 if(!parsed.success)return fail(res,400,"VALIDATION_ERROR","Corrective action update is invalid");
 const action=await CorrectiveAction.findOne({_id:req.params.id,organizationId:req.session!.organizationId});
 if(!action)return fail(res,404,"CORRECTIVE_ACTION_NOT_FOUND","Corrective action not found");
 const next=parsed.data.status;
 if(!(actionTransitions[action.status]??[]).includes(next))return fail(res,409,"INVALID_ACTION_TRANSITION","Corrective action transition is not permitted");
 if(next==="verified"&&!["owner","admin","quality_manager"].includes(req.session!.role))return fail(res,403,"VERIFICATION_ROLE_REQUIRED","Only quality leadership can verify corrective action effectiveness");
 if(next==="pending_verification"&&(!parsed.data.evidenceReference&&!action.evidenceReference))return fail(res,400,"EVIDENCE_REQUIRED","Evidence reference is required before verification");
 action.status=next;
 if(parsed.data.verificationNotes!==undefined)action.verificationNotes=parsed.data.verificationNotes;
 if(parsed.data.evidenceReference)action.evidenceReference=parsed.data.evidenceReference;
 if(next==="verified"){action.verifiedBy=new mongoose.Types.ObjectId(req.session!.userId);action.verifiedAt=new Date();}
 await action.save();
 await recordAudit(req,"corrective_action.status_changed","corrective_action",action._id,{status:next});
 res.json({data:action});
}));
router.patch("/nonconformances/:id/status",permit("owner","admin","quality_manager"),asyncRoute(async(req,res)=>{
 const parsed=z.object({status:z.enum(["contained","resolved"]),notes:z.string().trim().min(5).max(1000)}).safeParse(req.body);
 if(!parsed.success)return fail(res,400,"VALIDATION_ERROR","Nonconformance status update is invalid");
 const issue=await Nonconformance.findOne({_id:req.params.id,organizationId:req.session!.organizationId});
 if(!issue)return fail(res,404,"NONCONFORMANCE_NOT_FOUND","Nonconformance not found");
 const allowed=issue.status==="open"&&parsed.data.status==="contained"||issue.status==="contained"&&parsed.data.status==="resolved";
 if(!allowed)return fail(res,409,"INVALID_NONCONFORMANCE_TRANSITION","Nonconformance must move from open to contained to resolved");
 if(parsed.data.status==="resolved"&&!await CorrectiveAction.exists({organizationId:req.session!.organizationId,nonconformanceId:issue._id,status:"verified"}))return fail(res,409,"VERIFICATION_REQUIRED","A verified corrective action is required before resolution");
 const previous=issue.status;issue.status=parsed.data.status;await issue.save();
 await recordAudit(req,"nonconformance.status_changed","nonconformance",issue._id,{from:previous,to:issue.status,notes:parsed.data.notes});
 res.json({data:issue});
}));

router.get("/recalls",asyncRoute(async(req,res)=>{
 const filter:Record<string,unknown>={organizationId:req.session!.organizationId};
 if(typeof req.query.status==="string"&&["draft","assessing","approved","active","closed","withdrawn"].includes(req.query.status))filter.status=req.query.status;
 const data=await RecallCase.find(filter).sort({createdAt:-1}).limit(200).populate("initiatingLotId","lotCode status").populate("createdBy","name");
 res.json({data});
}));
router.post("/recalls",permit("owner","admin","quality_manager"),asyncRoute(async(req,res)=>{
 const parsed=z.object({code:z.string().trim().min(3).max(32).regex(/^[A-Za-z0-9_-]+$/),title:z.string().trim().min(5).max(180),reason:z.string().trim().min(10).max(2000),severity:z.enum(["low","high","critical"]),initiatingLotId:z.string().regex(/^[a-f\\d]{24}$/i)}).safeParse(req.body);
 if(!parsed.success)return fail(res,400,"VALIDATION_ERROR","Recall case details are invalid");
 const duplicateCase=await RecallCase.findOne({organizationId:req.session!.organizationId,code:parsed.data.code.toUpperCase()});
 if(duplicateCase)return fail(res,409,"RECALL_CODE_EXISTS","Recall case code already exists in this organization");
 const lot=await Lot.findOne({_id:parsed.data.initiatingLotId,organizationId:req.session!.organizationId});
 if(!lot)return fail(res,404,"INITIATING_LOT_NOT_FOUND","Initiating lot not found");
 const links=await LotGenealogy.find({organizationId:req.session!.organizationId}).select("inputLotId outputLotId").lean();
 const scope=resolveRecallScope(links.map((edge:any)=>({inputLotId:String(edge.inputLotId),outputLotId:String(edge.outputLotId)})),String(lot._id));
 const lots=await Lot.find({organizationId:req.session!.organizationId,_id:{$in:scope}});
 const recall=await RecallCase.create({...parsed.data,code:parsed.data.code.toUpperCase(),organizationId:req.session!.organizationId,initiatingLotId:lot._id,scopeLotIds:lots.map(item=>item._id),affectedQuantity:lots.reduce((sum,item)=>sum+item.quantity,0),scopeCalculatedAt:new Date(),createdBy:req.session!.userId});
 await RecallEvent.create({organizationId:req.session!.organizationId,recallId:recall._id,action:"created",toStatus:"draft",actorId:req.session!.userId,notes:"Initial genealogy impact snapshot created"});
 await recordAudit(req,"recall.created","recall",recall._id,{code:recall.code,scopeLotCount:lots.length,affectedQuantity:recall.affectedQuantity});
 res.status(201).json({data:recall,impact:{lotCount:lots.length,affectedQuantity:recall.affectedQuantity,lotIds:scope}});
}));
router.get("/recalls/:id/impact",asyncRoute(async(req,res)=>{
 const recall=await RecallCase.findOne({_id:req.params.id,organizationId:req.session!.organizationId});
 if(!recall)return fail(res,404,"RECALL_NOT_FOUND","Recall case not found");
 const [lots,links]=await Promise.all([Lot.find({organizationId:req.session!.organizationId,_id:{$in:recall.scopeLotIds}}).populate("productId","code name").populate("facilityId","code name"),LotGenealogy.find({organizationId:req.session!.organizationId,$or:[{inputLotId:{$in:recall.scopeLotIds}},{outputLotId:{$in:recall.scopeLotIds}}]})]);
 res.json({data:{recall,lots,links,scopeLotCount:lots.length,affectedQuantity:recall.affectedQuantity,scopeCalculatedAt:recall.scopeCalculatedAt}});
}));
router.patch("/recalls/:id/status",permit("owner","admin","quality_manager"),asyncRoute(async(req,res)=>{
 const parsed=z.object({status:z.enum(["assessing","approved","active","closed","withdrawn"]),notes:z.string().trim().max(2000).default("")}).safeParse(req.body);
 if(!parsed.success)return fail(res,400,"VALIDATION_ERROR","Recall lifecycle update is invalid");
 const recall=await RecallCase.findOne({_id:req.params.id,organizationId:req.session!.organizationId});
 if(!recall)return fail(res,404,"RECALL_NOT_FOUND","Recall case not found");
 if(!canTransitionRecall(recall.status,parsed.data.status))return fail(res,409,"INVALID_RECALL_TRANSITION","Recall must be assessed and approved before activation");
 if(parsed.data.status==="approved"&&!["owner","admin","quality_manager"].includes(req.session!.role))return fail(res,403,"RECALL_APPROVAL_ROLE_REQUIRED","Recall approval requires quality leadership");
 if(parsed.data.status==="active"){
  if(recall.status!=="approved"||!recall.approvedAt)return fail(res,409,"RECALL_APPROVAL_REQUIRED","Recall must be approved before activation");
  const lots=await Lot.find({organizationId:req.session!.organizationId,_id:{$in:recall.scopeLotIds}});
  if(lots.length!==recall.scopeLotIds.length)return fail(res,409,"RECALL_SCOPE_CHANGED","One or more affected lots are no longer available in this organization");
  for(const lot of lots){lot.status="recalled";await lot.save();await LotEvent.create({organizationId:req.session!.organizationId,lotId:lot._id,eventType:"recalled",facilityId:lot.facilityId,quantity:lot.quantity,reference:recall.code,notes:"Recall activated: "+recall.title,occurredAt:new Date(),actorId:req.session!.userId});}
  recall.activatedAt=new Date();
 }
 if(parsed.data.status==="approved"){recall.approvedAt=new Date();recall.approvedBy=new mongoose.Types.ObjectId(req.session!.userId);}
 if(parsed.data.status==="closed")recall.closedAt=new Date();
 const previous=recall.status;recall.status=parsed.data.status;recall.decisionNotes=parsed.data.notes;await recall.save();
 await RecallEvent.create({organizationId:req.session!.organizationId,recallId:recall._id,action:"status_changed",fromStatus:previous,toStatus:recall.status,actorId:req.session!.userId,notes:parsed.data.notes});
 await recordAudit(req,"recall.status_changed","recall",recall._id,{from:previous,to:recall.status,scopeLotCount:recall.scopeLotIds.length});
 res.json({data:recall});
}));
router.get("/recalls/:id/evidence-pack",asyncRoute(async(req,res)=>{
 const recall=await RecallCase.findOne({_id:req.params.id,organizationId:req.session!.organizationId});
 if(!recall)return fail(res,404,"RECALL_NOT_FOUND","Recall case not found");
 const scope={organizationId:req.session!.organizationId,_id:{$in:recall.scopeLotIds}};
 const [lots,events,links,inspections,temperatureReadings,labResults,nonconformances,correctiveActions,recallEvents]=await Promise.all([
  Lot.find(scope).populate("productId","code name allergens").populate("facilityId","code name"),
  LotEvent.find({organizationId:req.session!.organizationId,lotId:{$in:recall.scopeLotIds}}).sort({occurredAt:1}),
  LotGenealogy.find({organizationId:req.session!.organizationId,$or:[{inputLotId:{$in:recall.scopeLotIds}},{outputLotId:{$in:recall.scopeLotIds}}]}),
  HaccpInspection.find({organizationId:req.session!.organizationId,lotId:{$in:recall.scopeLotIds}}),
  TemperatureReading.find({organizationId:req.session!.organizationId,lotId:{$in:recall.scopeLotIds}}),
  LabResult.find({organizationId:req.session!.organizationId,lotId:{$in:recall.scopeLotIds}}),
  Nonconformance.find({organizationId:req.session!.organizationId,lotId:{$in:recall.scopeLotIds}}),
  CorrectiveAction.find({organizationId:req.session!.organizationId,nonconformanceId:{$in:await Nonconformance.find({organizationId:req.session!.organizationId,lotId:{$in:recall.scopeLotIds}}).distinct("_id")}}),
  RecallEvent.find({organizationId:req.session!.organizationId,recallId:recall._id}).sort({at:1})
 ]);
 res.json({data:{generatedAt:new Date(),recall,lots,genealogy:links,lotEvents:events,haccpInspections:inspections,temperatureReadings,labResults,nonconformances,correctiveActions,recallEvents,scope:{lotCount:lots.length,affectedQuantity:recall.affectedQuantity}}});
}));

import { scoreSupplierAssurance, validateAuditChecklist } from "../assurance.js";
const SupplierAssessment=model("FoodShieldSupplierAssessment",new Schema({organizationId:{type:Schema.Types.ObjectId,required:true,index:true,immutable:true},supplierId:{type:Schema.Types.ObjectId,required:true,index:true,immutable:true},version:{type:Number,required:true,default:1},answers:[{questionKey:{type:String,required:true},weight:{type:Number,required:true},result:{type:String,enum:["pass","partial","fail","not_applicable"],required:true},evidenceReference:{type:String,default:""}}],score:{type:Number,required:true,min:0,max:100},riskBand:{type:String,enum:["low","moderate","high","critical"],required:true},summary:{type:Schema.Types.Mixed,required:true},status:{type:String,enum:["submitted","accepted","conditional","rejected"],default:"submitted"},decisionNotes:{type:String,default:""},reviewedBy:{type:Schema.Types.ObjectId},reviewedAt:{type:Date},createdBy:{type:Schema.Types.ObjectId,required:true,immutable:true}},{timestamps:true}).index({organizationId:1,supplierId:1,createdAt:-1}));
const InternalAudit=model("FoodShieldInternalAudit",new Schema({organizationId:{type:Schema.Types.ObjectId,required:true,index:true,immutable:true},code:{type:String,required:true,uppercase:true},facilityId:{type:Schema.Types.ObjectId,required:true,index:true},title:{type:String,required:true,trim:true},scope:{type:String,required:true,trim:true},plannedAt:{type:Date,required:true},status:{type:String,enum:["planned","in_progress","completed","cancelled"],default:"planned"},checklist:[{key:{type:String,required:true},title:{type:String,required:true},result:{type:String,enum:["pass","fail","not_checked"],default:"not_checked"},evidenceReference:{type:String,default:""}}],summary:{type:Schema.Types.Mixed},history:[{action:{type:String,required:true},fromStatus:String,toStatus:{type:String,required:true},actorId:{type:Schema.Types.ObjectId,required:true},at:{type:Date,default:Date.now},notes:{type:String,default:""}}],createdBy:{type:Schema.Types.ObjectId,required:true,immutable:true}},{timestamps:true}).index({organizationId:1,code:1},{unique:true}).index({organizationId:1,status:1,plannedAt:1}));
router.get("/supplier-assessments",asyncRoute(async(req,res)=>{
 const filter:Record<string,unknown>={organizationId:req.session!.organizationId};
 if(typeof req.query.supplierId==="string"&&mongoose.isValidObjectId(req.query.supplierId))filter.supplierId=req.query.supplierId;
 if(typeof req.query.status==="string"&&["submitted","accepted","conditional","rejected"].includes(req.query.status))filter.status=req.query.status;
 const data=await SupplierAssessment.find(filter).sort({createdAt:-1}).limit(200).populate("supplierId","code name category status").populate("createdBy","name").populate("reviewedBy","name");
 res.json({data});
}));
router.post("/supplier-assessments",permit("owner","admin","quality_manager","facility_manager"),asyncRoute(async(req,res)=>{
 const parsed=z.object({supplierId:z.string().regex(/^[a-f\\d]{24}$/i),answers:z.array(z.object({questionKey:z.string().trim().min(2).max(80),weight:z.number().min(0.1).max(10),result:z.enum(["pass","partial","fail","not_applicable"]),evidenceReference:evidenceRef.optional().default("")})).min(1).max(50)}).safeParse(req.body);
 if(!parsed.success)return fail(res,400,"VALIDATION_ERROR","Supplier assurance answers are invalid");
 const supplier=await Supplier.findOne({_id:parsed.data.supplierId,organizationId:req.session!.organizationId});
 if(!supplier)return fail(res,404,"SUPPLIER_NOT_FOUND","Supplier not found in this organization");
 let summary;try{summary=scoreSupplierAssurance(parsed.data.answers);}catch(error){return fail(res,400,"INVALID_ASSESSMENT",error instanceof Error?error.message:"Assessment is invalid");}
 const assessment=await SupplierAssessment.create({organizationId:req.session!.organizationId,supplierId:supplier._id,answers:parsed.data.answers,score:summary.score,riskBand:summary.band,summary,status:"submitted",createdBy:req.session!.userId});
 await recordAudit(req,"supplier_assessment.submitted","supplier_assessment",assessment._id,{supplierId:supplier._id,score:summary.score,riskBand:summary.band});
 res.status(201).json({data:assessment});
}));
router.patch("/supplier-assessments/:id/decision",permit("owner","admin","quality_manager"),asyncRoute(async(req,res)=>{
 const parsed=z.object({decision:z.enum(["accepted","conditional","rejected"]),notes:z.string().trim().min(5).max(2000)}).safeParse(req.body);
 if(!parsed.success)return fail(res,400,"VALIDATION_ERROR","A valid assessment decision and review notes are required");
 const assessment=await SupplierAssessment.findOne({_id:req.params.id,organizationId:req.session!.organizationId});
 if(!assessment)return fail(res,404,"ASSESSMENT_NOT_FOUND","Supplier assessment not found");
 if(assessment.status!=="submitted")return fail(res,409,"ASSESSMENT_ALREADY_REVIEWED","Only submitted assessments can be reviewed");
 assessment.status=parsed.data.decision;assessment.decisionNotes=parsed.data.notes;assessment.reviewedBy=new mongoose.Types.ObjectId(req.session!.userId);assessment.reviewedAt=new Date();await assessment.save();
 await recordAudit(req,"supplier_assessment.reviewed","supplier_assessment",assessment._id,{decision:assessment.status,score:assessment.score});
 res.json({data:assessment});
}));
router.get("/internal-audits",asyncRoute(async(req,res)=>{
 const filter:Record<string,unknown>={organizationId:req.session!.organizationId};
 if(typeof req.query.status==="string"&&["planned","in_progress","completed","cancelled"].includes(req.query.status))filter.status=req.query.status;
 const data=await InternalAudit.find(filter).sort({plannedAt:-1}).limit(200).populate("facilityId","code name").populate("createdBy","name");
 res.json({data});
}));
router.post("/internal-audits",permit("owner","admin","quality_manager","facility_manager"),asyncRoute(async(req,res)=>{
 const parsed=z.object({code:z.string().trim().min(3).max(32).regex(/^[A-Za-z0-9_-]+$/),facilityId:z.string().regex(/^[a-f\\d]{24}$/i),title:z.string().trim().min(5).max(160),scope:z.string().trim().min(10).max(2000),plannedAt:z.coerce.date(),checklist:z.array(z.object({key:z.string().trim().min(2).max(80),title:z.string().trim().min(3).max(180)})).min(1).max(40)}).safeParse(req.body);
 if(!parsed.success)return fail(res,400,"VALIDATION_ERROR","Internal audit details and checklist are invalid");
 const facility=await Facility.findOne({_id:parsed.data.facilityId,organizationId:req.session!.organizationId,status:"active"});
 if(!facility)return fail(res,404,"ACTIVE_FACILITY_NOT_FOUND","Audit facility must be active and belong to this organization");
 const checklist=parsed.data.checklist.map(item=>({...item,result:"not_checked",evidenceReference:""}));
 const audit=await InternalAudit.create({...parsed.data,code:parsed.data.code.toUpperCase(),organizationId:req.session!.organizationId,checklist,status:"planned",history:[{action:"created",toStatus:"planned",actorId:req.session!.userId,notes:"Internal audit scheduled"}],createdBy:req.session!.userId});
 await recordAudit(req,"internal_audit.created","internal_audit",audit._id,{code:audit.code,facilityId:facility._id,checklistCount:checklist.length});
 res.status(201).json({data:audit});
}));
router.patch("/internal-audits/:id",permit("owner","admin","quality_manager","facility_manager"),asyncRoute(async(req,res)=>{
 const parsed=z.object({status:z.enum(["in_progress","completed","cancelled"]).optional(),checklist:z.array(z.object({key:z.string().trim().min(2).max(80),result:z.enum(["pass","fail","not_checked"]),evidenceReference:evidenceRef.optional().default("")})).min(1).max(40).optional(),notes:z.string().trim().max(2000).default("")}).refine(v=>v.status!==undefined||v.checklist!==undefined,{message:"An audit update is required"}).safeParse(req.body);
 if(!parsed.success)return fail(res,400,"VALIDATION_ERROR","Internal audit update is invalid");
 const audit=await InternalAudit.findOne({_id:req.params.id,organizationId:req.session!.organizationId});
 if(!audit)return fail(res,404,"INTERNAL_AUDIT_NOT_FOUND","Internal audit not found");
 if(audit.status==="completed"||audit.status==="cancelled")return fail(res,409,"AUDIT_TERMINAL_STATE","Completed or cancelled audits cannot be changed");
 if(parsed.data.checklist){
  const existing=new Map(audit.checklist.map((item:any)=>[item.key,item]));
  if(parsed.data.checklist.length!==audit.checklist.length||parsed.data.checklist.some(item=>!existing.has(item.key)))return fail(res,400,"CHECKLIST_MISMATCH","Audit checklist keys must match the scheduled checklist");
  audit.checklist=parsed.data.checklist as any;
 }
 const next=parsed.data.status??audit.status;
 if(next==="in_progress"&&audit.status!=="planned")return fail(res,409,"INVALID_AUDIT_TRANSITION","Only planned audits can start");
 if(next==="completed"){
  if(audit.status!=="in_progress")return fail(res,409,"AUDIT_NOT_STARTED","An audit must be in progress before completion");
  let summary;try{summary=validateAuditChecklist(audit.checklist as any);}catch(error){return fail(res,400,"AUDIT_CHECKLIST_INCOMPLETE",error instanceof Error?error.message:"Checklist is incomplete");}
  audit.summary=summary;
 }
 if(next==="cancelled"&&audit.status!=="planned")return fail(res,409,"INVALID_AUDIT_TRANSITION","Only planned audits can be cancelled");
 const previous=audit.status;audit.status=next;
 audit.history.push({action:"status_changed",fromStatus:previous,toStatus:next,actorId:new mongoose.Types.ObjectId(req.session!.userId),at:new Date(),notes:parsed.data.notes} as any);
 await audit.save();
 await recordAudit(req,"internal_audit.updated","internal_audit",audit._id,{from:previous,to:next,summary:audit.summary});
 res.json({data:audit});
}));

import {evaluateAllergenChangeover,evaluateSanitation} from "../sanitation.js";
const SanitationVerification=model("FoodShieldSanitationVerification",new Schema({organizationId:{type:Schema.Types.ObjectId,required:true,index:true,immutable:true},cycleCode:{type:String,required:true,uppercase:true,immutable:true},facilityId:{type:Schema.Types.ObjectId,required:true,immutable:true},zone:{type:String,required:true,trim:true,immutable:true},cleaningMethod:{type:String,required:true,trim:true,immutable:true},verifiedAt:{type:Date,required:true,immutable:true},result:{type:String,enum:["pass","fail"],required:true,immutable:true},visualInspection:{type:Boolean,required:true,immutable:true},chemicalConcentration:{type:Number,immutable:true},minimumConcentration:{type:Number,immutable:true},maximumConcentration:{type:Number,immutable:true},reason:{type:String,default:"",immutable:true},evidenceReference:{type:String,default:"",immutable:true},verifiedBy:{type:Schema.Types.ObjectId,required:true,immutable:true}},{timestamps:true}).index({organizationId:1,cycleCode:1},{unique:true}).index({organizationId:1,facilityId:1,verifiedAt:-1}));
const AllergenChangeover=model("FoodShieldAllergenChangeover",new Schema({organizationId:{type:Schema.Types.ObjectId,required:true,index:true,immutable:true},lotId:{type:Schema.Types.ObjectId,required:true,immutable:true},facilityId:{type:Schema.Types.ObjectId,required:true,immutable:true},previousProductId:{type:Schema.Types.ObjectId,required:true,immutable:true},targetProductId:{type:Schema.Types.ObjectId,required:true,immutable:true},previousAllergens:[{type:String}],targetAllergens:[{type:String}],removedAllergens:[{type:String}],addedAllergens:[{type:String}],cleaningProcedure:{type:String,required:true,immutable:true},visualInspection:{type:Boolean,required:true,immutable:true},swabResult:{type:String,enum:["pass","fail","not_required","not_performed"],required:true,immutable:true},requiresSwab:{type:Boolean,required:true,immutable:true},result:{type:String,enum:["pass","fail"],required:true,immutable:true},reason:{type:String,default:"",immutable:true},evidenceReference:{type:String,default:"",immutable:true},verifiedBy:{type:Schema.Types.ObjectId,required:true,immutable:true},verifiedAt:{type:Date,required:true,immutable:true}},{timestamps:true}).index({organizationId:1,lotId:1,verifiedAt:-1}).index({organizationId:1,facilityId:1,verifiedAt:-1}));
router.get("/sanitation-verifications",asyncRoute(async(req,res)=>{const filter:Record<string,unknown>={organizationId:req.session!.organizationId};if(typeof req.query.facilityId==="string"&&mongoose.isValidObjectId(req.query.facilityId))filter.facilityId=req.query.facilityId;if(typeof req.query.result==="string"&&["pass","fail"].includes(req.query.result))filter.result=req.query.result;const data=await SanitationVerification.find(filter).sort({verifiedAt:-1}).limit(200).populate("facilityId","code name").lean();res.json({data});}));
router.post("/sanitation-verifications",permit("owner","admin","quality_manager","facility_manager"),asyncRoute(async(req,res)=>{
 const parsed=z.object({cycleCode:z.string().trim().min(2).max(32).regex(/^[A-Za-z0-9_-]+$/),facilityId:z.string().regex(/^[a-f\\d]{24}$/i),zone:z.string().trim().min(2).max(100),cleaningMethod:z.string().trim().min(5).max(500),verifiedAt:z.coerce.date(),visualInspection:z.boolean(),chemicalConcentration:z.number().finite().optional(),minimumConcentration:z.number().finite().optional(),maximumConcentration:z.number().finite().optional(),result:z.enum(["pass","fail"]),evidenceReference:evidenceRef.optional()}).safeParse(req.body);
 if(!parsed.success)return fail(res,400,"VALIDATION_ERROR","Sanitation verification fields are invalid");
 if(parsed.data.verifiedAt.getTime()>Date.now()+5*60*1000)return fail(res,400,"INVALID_VERIFICATION_TIME","Verification time cannot be in the future");
 const org=req.session!.organizationId,facility=await Facility.findOne({_id:parsed.data.facilityId,organizationId:org,status:"active"});if(!facility)return fail(res,404,"FACILITY_NOT_FOUND","Active facility not found in this organization");
 let evaluation;try{evaluation=evaluateSanitation(parsed.data);}catch(error){return fail(res,400,"INVALID_SANITATION_LIMITS",error instanceof Error?error.message:"Sanitation limits are invalid");}
 try{
  const record=await SanitationVerification.create({...parsed.data,cycleCode:parsed.data.cycleCode.toUpperCase(),organizationId:org,facilityId:facility._id,result:evaluation.result,reason:evaluation.reason,verifiedBy:req.session!.userId});
  let nonconformanceId:string|undefined;if(evaluation.result==="fail"){const issue=await Nonconformance.create({organizationId:org,facilityId:facility._id,title:"Failed sanitation verification: "+record.cycleCode,severity:"high",description:evaluation.reason||"Sanitation verification did not pass. "+parsed.data.zone,createdBy:req.session!.userId});nonconformanceId=String(issue._id);}
  await recordAudit(req,"sanitation.verification_recorded","sanitation_verification",record._id,{cycleCode:record.cycleCode,result:record.result,facilityId:facility._id,nonconformanceId});
  res.status(201).json({data:record,nonconformanceId});
 }catch(error){if(duplicate(error))return fail(res,409,"SANITATION_CODE_EXISTS","This sanitation cycle code already exists");throw error;}
}));
router.get("/allergen-changeovers",asyncRoute(async(req,res)=>{const filter:Record<string,unknown>={organizationId:req.session!.organizationId};if(typeof req.query.lotId==="string"&&mongoose.isValidObjectId(req.query.lotId))filter.lotId=req.query.lotId;const data=await AllergenChangeover.find(filter).sort({verifiedAt:-1}).limit(200).populate("lotId","lotCode status").populate("previousProductId","code name allergens").populate("targetProductId","code name allergens").lean();res.json({data});}));
router.post("/lots/:id/allergen-changeovers",permit("owner","admin","quality_manager","facility_manager"),asyncRoute(async(req,res)=>{
 const parsed=z.object({previousProductId:z.string().regex(/^[a-f\\d]{24}$/i),cleaningProcedure:z.string().trim().min(5).max(1000),visualInspection:z.boolean(),swabResult:z.enum(["pass","fail","not_required","not_performed"]),evidenceReference:evidenceRef.optional(),verifiedAt:z.coerce.date()}).safeParse(req.body);
 if(!parsed.success)return fail(res,400,"VALIDATION_ERROR","Allergen changeover details are invalid");
 if(parsed.data.verifiedAt.getTime()>Date.now()+5*60*1000)return fail(res,400,"INVALID_VERIFICATION_TIME","Verification time cannot be in the future");
 const org=req.session!.organizationId,lot=await Lot.findOne({_id:req.params.id,organizationId:org});if(!lot)return fail(res,404,"LOT_NOT_FOUND","Target lot not found");
 const [previous,target,facility]=await Promise.all([Product.findOne({_id:parsed.data.previousProductId,organizationId:org}),Product.findOne({_id:lot.productId,organizationId:org}),Facility.findOne({_id:lot.facilityId,organizationId:org})]);
 if(!previous||!target||!facility)return fail(res,404,"PRODUCT_OR_FACILITY_NOT_FOUND","Previous product, target product or facility not found in this organization");
 if(String(previous._id)===String(target._id))return fail(res,400,"SAME_PRODUCT_CHANGEOVER","Select a different previous product");
 const evaluation=evaluateAllergenChangeover({previousAllergens:previous.allergens??[],targetAllergens:target.allergens??[],cleaningProcedure:parsed.data.cleaningProcedure,visualInspection:parsed.data.visualInspection,swabResult:parsed.data.swabResult});
 const record=await AllergenChangeover.create({organizationId:org,lotId:lot._id,facilityId:facility._id,previousProductId:previous._id,targetProductId:target._id,previousAllergens:previous.allergens??[],targetAllergens:target.allergens??[],removedAllergens:evaluation.removedAllergens,addedAllergens:evaluation.addedAllergens,cleaningProcedure:parsed.data.cleaningProcedure,visualInspection:parsed.data.visualInspection,swabResult:parsed.data.swabResult,requiresSwab:evaluation.requiresSwab,result:evaluation.result,reason:evaluation.reason,evidenceReference:parsed.data.evidenceReference??"",verifiedBy:req.session!.userId,verifiedAt:parsed.data.verifiedAt});
 let nonconformanceId:string|undefined;if(evaluation.result==="fail"){const issue=await Nonconformance.create({organizationId:org,facilityId:facility._id,lotId:lot._id,title:"Failed allergen changeover: "+lot.lotCode,severity:"critical",description:evaluation.reason+" Previous allergens: "+evaluation.removedAllergens.join(", ")+"; target allergens: "+evaluation.addedAllergens.join(", "),createdBy:req.session!.userId});nonconformanceId=String(issue._id);}
 await recordAudit(req,"allergen.changeover_verified","allergen_changeover",record._id,{lotId:lot._id,result:record.result,requiresSwab:record.requiresSwab,removedAllergens:record.removedAllergens,nonconformanceId});
 res.status(201).json({data:record,nonconformanceId,methodology:evaluation.methodology});
}));


import { evaluateReleaseReadiness, summarizeTemperatureExcursion } from "../release-governance.js";
const TemperatureExcursion=model("FoodShieldTemperatureExcursion",new Schema({organizationId:{type:Schema.Types.ObjectId,required:true,index:true,immutable:true},lotId:{type:Schema.Types.ObjectId,required:true,immutable:true},facilityId:{type:Schema.Types.ObjectId,required:true,immutable:true},readingIds:[{type:Schema.Types.ObjectId,immutable:true}],windowStart:{type:Date,required:true,immutable:true},windowEnd:{type:Date,required:true,immutable:true},readingCount:{type:Number,required:true,immutable:true},failedCount:{type:Number,required:true,immutable:true},minimumValue:{type:Number,required:true,immutable:true},maximumValue:{type:Number,required:true,immutable:true},unit:{type:String,required:true,immutable:true},status:{type:String,enum:["open","contained","closed"],default:"open"},investigation:{type:String,default:"",trim:true},disposition:{type:String,enum:["pending","product_assessment_required","no_product_impact"],default:"pending"},createdBy:{type:Schema.Types.ObjectId,required:true,immutable:true},reviewedBy:{type:Schema.Types.ObjectId},reviewedAt:{type:Date}},{timestamps:true}).index({organizationId:1,lotId:1,windowStart:1},{unique:true}).index({organizationId:1,status:1,windowStart:-1}));
const LotReleaseAssessment=model("FoodShieldLotReleaseAssessment",new Schema({organizationId:{type:Schema.Types.ObjectId,required:true,index:true,immutable:true},lotId:{type:Schema.Types.ObjectId,required:true,immutable:true},facilityId:{type:Schema.Types.ObjectId,required:true,immutable:true},snapshotAt:{type:Date,required:true,immutable:true},decision:{type:String,enum:["eligible","blocked"],required:true,immutable:true},gates:[{key:{type:String,required:true},status:{type:String,enum:["pass","blocked","review"],required:true},detail:{type:String,required:true}}],approvedBy:{type:Schema.Types.ObjectId,immutable:true},approvedAt:{type:Date,immutable:true},createdBy:{type:Schema.Types.ObjectId,required:true,immutable:true}},{timestamps:true}).index({organizationId:1,lotId:1,snapshotAt:-1}));
const excursionDisposition=z.enum(["product_assessment_required","no_product_impact"]);
router.get("/cold-chain/excursions",asyncRoute(async(req,res)=>{const filter:Record<string,unknown>={organizationId:req.session!.organizationId};if(typeof req.query.status==="string"&&["open","contained","closed"].includes(req.query.status))filter.status=req.query.status;if(typeof req.query.lotId==="string"&&mongoose.isValidObjectId(req.query.lotId))filter.lotId=req.query.lotId;const data=await TemperatureExcursion.find(filter).sort({windowStart:-1}).limit(200).populate("lotId","lotCode status").populate("facilityId","code name");res.json({data});}));
router.post("/lots/:id/cold-chain/excursions",permit("owner","admin","quality_manager","facility_manager"),asyncRoute(async(req,res)=>{
 const parsed=z.object({from:z.coerce.date(),to:z.coerce.date(),investigation:z.string().trim().max(2000).default("")}).safeParse(req.body);if(!parsed.success||parsed.data.to<=parsed.data.from||parsed.data.to.getTime()-parsed.data.from.getTime()>31*24*60*60*1000)return fail(res,400,"INVALID_EXCURSION_WINDOW","Choose a valid window of at most 31 days");
 const lot=await Lot.findOne({_id:req.params.id,organizationId:req.session!.organizationId});if(!lot)return fail(res,404,"LOT_NOT_FOUND","Lot not found");
 const readings=await TemperatureReading.find({organizationId:req.session!.organizationId,lotId:lot._id,measuredAt:{$gte:parsed.data.from,$lte:parsed.data.to}}).sort({measuredAt:1});
 if(!readings.length)return fail(res,404,"NO_TEMPERATURE_READINGS","No temperature readings exist in the selected window");
 const summary=summarizeTemperatureExcursion(readings.map(r=>({id:String(r._id),value:r.measuredValue,unit:r.unit,at:r.measuredAt,result:r.result})));
 if(!summary.failedCount)return fail(res,409,"NO_EXCURSION_DETECTED","The selected window contains no recorded out-of-range temperature readings");
 try{const record=await TemperatureExcursion.create({organizationId:req.session!.organizationId,lotId:lot._id,facilityId:lot.facilityId,readingIds:readings.map(r=>r._id),windowStart:summary.windowStart,windowEnd:summary.windowEnd,readingCount:summary.readingCount,failedCount:summary.failedCount,minimumValue:summary.minimumValue,maximumValue:summary.maximumValue,unit:summary.unit,investigation:parsed.data.investigation,createdBy:req.session!.userId});await recordAudit(req,"cold_chain.excursion_opened","temperature_excursion",record._id,{lotId:lot._id,failedCount:record.failedCount,readingCount:record.readingCount});res.status(201).json({data:record});}catch(error){if(duplicate(error))return fail(res,409,"EXCURSION_EXISTS","An excursion already exists for this lot and time window");throw error;}
}));
router.patch("/cold-chain/excursions/:id/review",permit("owner","admin","quality_manager"),asyncRoute(async(req,res)=>{
 const parsed=z.object({status:z.enum(["contained","closed"]),disposition:excursionDisposition,investigation:z.string().trim().min(10).max(2000)}).safeParse(req.body);if(!parsed.success)return fail(res,400,"INVALID_EXCURSION_REVIEW","A valid disposition and investigation summary are required");
 const record=await TemperatureExcursion.findOne({_id:req.params.id,organizationId:req.session!.organizationId});if(!record)return fail(res,404,"EXCURSION_NOT_FOUND","Temperature excursion not found");if(record.status==="closed")return fail(res,409,"EXCURSION_CLOSED","A closed excursion cannot be changed");
 record.status=parsed.data.status;record.disposition=parsed.data.disposition;record.investigation=parsed.data.investigation;record.reviewedBy=req.session!.userId as unknown as mongoose.Types.ObjectId;record.reviewedAt=new Date();await record.save();await recordAudit(req,"cold_chain.excursion_reviewed","temperature_excursion",record._id,{status:record.status,disposition:record.disposition});res.json({data:record});
}));
router.post("/lots/:id/release-assessments",permit("owner","admin","quality_manager"),asyncRoute(async(req,res)=>{
 const lot=await Lot.findOne({_id:req.params.id,organizationId:req.session!.organizationId});if(!lot)return fail(res,404,"LOT_NOT_FOUND","Lot not found");if(!["quarantined","on_hold"].includes(lot.status))return fail(res,409,"LOT_NOT_IN_RELEASE_REVIEW","Only quarantined or on-hold lots can enter release review");
 const org=req.session!.organizationId;
 const [product,supplier,inspections,readings,labs,issues,sanitation,changeovers,excursions]=await Promise.all([
  Product.findOne({_id:lot.productId,organizationId:org}),lot.supplierId?Supplier.findOne({_id:lot.supplierId,organizationId:org}):Promise.resolve(null),
  HaccpInspection.find({organizationId:org,lotId:lot._id,status:"completed"}).sort({completedAt:-1}).limit(20),
  TemperatureReading.find({organizationId:org,lotId:lot._id}).sort({measuredAt:-1}).limit(100),
  LabResult.find({organizationId:org,lotId:lot._id}).sort({reportedAt:-1}).limit(100),
  Nonconformance.find({organizationId:org,lotId:lot._id,status:{$in:["open","contained"]}}).limit(100),
  SanitationVerification.find({organizationId:org,facilityId:lot.facilityId}).sort({verifiedAt:-1}).limit(100),
  AllergenChangeover.find({organizationId:org,lotId:lot._id}).sort({verifiedAt:-1}).limit(20),
  TemperatureExcursion.find({organizationId:org,lotId:lot._id,status:{$ne:"closed"}}).limit(100)
 ]);
 const gates=evaluateReleaseReadiness({productExists:!!product,supplierStatus:supplier?.status??"missing",inspectionCount:inspections.length,criticalInspectionFailures:inspections.reduce((n,x)=>n+(x.criticalFailures??0),0),temperatureCount:readings.length,failedTemperatureCount:readings.filter(x=>x.result==="non_compliant").length,labCount:labs.length,failedLabCount:labs.filter(x=>x.outcome==="fail").length,openNonconformanceCount:issues.length,latestSanitationResult:sanitation[0]?.result??"missing",failedAllergenChangeovers:changeovers.filter(x=>x.result==="fail").length,openExcursionCount:excursions.length});
 const assessment=await LotReleaseAssessment.create({organizationId:org,lotId:lot._id,facilityId:lot.facilityId,snapshotAt:new Date(),decision:gates.decision,gates:gates.gates,createdBy:req.session!.userId});await recordAudit(req,"lot.release_assessed","lot_release_assessment",assessment._id,{lotId:lot._id,decision:assessment.decision,blockedGates:gates.gates.filter(g=>g.status==="blocked").map(g=>g.key)});res.status(201).json({data:assessment});
}));
router.get("/lots/:id/release-assessments",asyncRoute(async(req,res)=>{const lot=await Lot.findOne({_id:req.params.id,organizationId:req.session!.organizationId});if(!lot)return fail(res,404,"LOT_NOT_FOUND","Lot not found");const data=await LotReleaseAssessment.find({organizationId:req.session!.organizationId,lotId:lot._id}).sort({snapshotAt:-1}).limit(30).populate("approvedBy","name email");res.json({data});}));
router.post("/release-assessments/:id/approve",permit("owner","admin","quality_manager"),asyncRoute(async(req,res)=>{
 const assessment=await LotReleaseAssessment.findOne({_id:req.params.id,organizationId:req.session!.organizationId});if(!assessment)return fail(res,404,"ASSESSMENT_NOT_FOUND","Release assessment not found");if(assessment.decision!=="eligible")return fail(res,409,"RELEASE_BLOCKED","Blocked release assessment cannot be approved");if(assessment.approvedAt)return fail(res,409,"ALREADY_APPROVED","This release assessment has already been approved");
 const lot=await Lot.findOne({_id:assessment.lotId,organizationId:req.session!.organizationId});if(!lot)return fail(res,404,"LOT_NOT_FOUND","Lot not found");if(!["quarantined","on_hold"].includes(lot.status))return fail(res,409,"LOT_STATUS_CHANGED","Lot status changed after assessment; create a fresh assessment");
 const fresh=await TemperatureReading.find({organizationId:req.session!.organizationId,lotId:lot._id}).sort({measuredAt:-1}).limit(100);if(fresh.some(x=>x.result==="non_compliant"))return fail(res,409,"NEW_TEMPERATURE_FAILURE","A new failed temperature reading requires a fresh assessment");
 assessment.approvedBy=req.session!.userId as unknown as mongoose.Types.ObjectId;assessment.approvedAt=new Date();await assessment.save();lot.status="released";await lot.save();await LotEvent.create({organizationId:req.session!.organizationId,lotId:lot._id,eventType:"released",facilityId:lot.facilityId,quantity:lot.quantity,notes:"Released after eligible quality assessment "+assessment._id,occurredAt:new Date(),actorId:req.session!.userId});await recordAudit(req,"lot.release_approved","lot",lot._id,{assessmentId:assessment._id});res.json({data:assessment,lot:{id:String(lot._id),lotCode:lot.lotCode,status:lot.status}});
}));

import {canTransitionSupplierAction,canVerifySupplierAction,hasSupplierResponseEvidence,type SupplierActionStatus} from "../supplier-corrective-action.js";
import { classifySupplierActionDue, summarizeSupplierActionAging, type SupplierActionLifecycle } from "../supplier-action-aging.js";
import { supplierEvidenceCategories, isSecureEvidenceReference, isIndependentEvidenceReviewer, isEvidenceCoverageComplete, nextEvidenceVersion } from "../supplier-capa-evidence.js";
const SupplierCorrectiveAction=model("FoodShieldSupplierCorrectiveAction",new Schema({
 organizationId:{type:Schema.Types.ObjectId,required:true,immutable:true,index:true},
 requestCode:{type:String,required:true,uppercase:true,trim:true},
 supplierId:{type:Schema.Types.ObjectId,required:true,immutable:true},
 assessmentId:{type:Schema.Types.ObjectId,default:null,immutable:true},
 nonconformanceId:{type:Schema.Types.ObjectId,default:null,immutable:true},
 title:{type:String,required:true,trim:true,maxlength:180},
 finding:{type:String,required:true,trim:true,maxlength:3000},
 requestedCorrection:{type:String,required:true,trim:true,maxlength:3000},
 priority:{type:String,enum:["low","normal","high","critical"],default:"high"},
 dueAt:{type:Date,required:true},
 ownerId:{type:Schema.Types.ObjectId,required:true},
 createdBy:{type:Schema.Types.ObjectId,required:true,immutable:true},
 status:{type:String,enum:["requested","acknowledged","response_submitted","rework_required","verified","closed"],default:"requested"},
 requiredEvidenceCategories:{type:[{type:String,enum:supplierEvidenceCategories}],default:[]},
 evidenceCycle:{type:Number,default:1,min:1},
 responseSummary:{type:String,default:"",trim:true,maxlength:3000},
 evidenceReferences:{type:[{type:String,trim:true,maxlength:500}],default:[]},
 responseSubmittedAt:{type:Date,default:null},
 reviewedBy:{type:Schema.Types.ObjectId,default:null},
 reviewedAt:{type:Date,default:null},
 reviewNotes:{type:String,default:"",trim:true,maxlength:2000},
 eventSequence:{type:Number,default:1,min:1}
},{timestamps:true}).index({organizationId:1,requestCode:1},{unique:true}).index({organizationId:1,status:1,dueAt:1}).index({organizationId:1,supplierId:1,createdAt:-1}));
const SupplierCorrectiveActionEvent=model("FoodShieldSupplierCorrectiveActionEvent",new Schema({
 organizationId:{type:Schema.Types.ObjectId,required:true,immutable:true,index:true},
 actionId:{type:Schema.Types.ObjectId,required:true,immutable:true},
 sequence:{type:Number,required:true,immutable:true},
 action:{type:String,enum:["requested","acknowledged","response_submitted","rework_required","verified","closed"],required:true,immutable:true},
 fromStatus:{type:String,default:null,immutable:true},
 toStatus:{type:String,required:true,immutable:true},
 actorId:{type:Schema.Types.ObjectId,required:true,immutable:true},
 notes:{type:String,default:"",trim:true,maxlength:2000,immutable:true},
 occurredAt:{type:Date,required:true,immutable:true}
},{versionKey:false,strict:true}).index({organizationId:1,actionId:1,sequence:1},{unique:true}).index({organizationId:1,occurredAt:-1}));
const appendSupplierActionEvent=async(input:{organizationId:string;actionId:mongoose.Types.ObjectId;sequence:number;action:string;fromStatus:string|null;toStatus:string;actorId:string;notes:string})=>SupplierCorrectiveActionEvent.create({...input,occurredAt:new Date()});
const SupplierActionEvidence=model("FoodShieldSupplierActionEvidence",new Schema({
 organizationId:{type:Schema.Types.ObjectId,required:true,immutable:true,index:true},
 actionId:{type:Schema.Types.ObjectId,required:true,immutable:true,index:true},
 cycle:{type:Number,required:true,immutable:true,min:1},
 category:{type:String,enum:supplierEvidenceCategories,required:true,immutable:true},
 version:{type:Number,required:true,immutable:true,min:1},
 evidenceReference:{type:String,required:true,trim:true,maxlength:500,immutable:true},
 submittedBy:{type:Schema.Types.ObjectId,required:true,immutable:true},
 submittedAt:{type:Date,required:true,immutable:true},
 decision:{type:String,enum:["pending","accepted","rejected","more_info"],default:"pending"},
 reviewerId:{type:Schema.Types.ObjectId,default:null},
 reviewedAt:{type:Date,default:null},
 rationale:{type:String,default:"",trim:true,maxlength:1000},
 eventSequence:{type:Number,default:1,min:1}
},{timestamps:true}).index({organizationId:1,actionId:1,cycle:1,category:1,version:1},{unique:true}).index({organizationId:1,actionId:1,cycle:1,category:1,version:-1}));
const SupplierActionEvidenceEvent=model("FoodShieldSupplierActionEvidenceEvent",new Schema({
 organizationId:{type:Schema.Types.ObjectId,required:true,immutable:true,index:true},
 actionId:{type:Schema.Types.ObjectId,required:true,immutable:true,index:true},
 evidenceId:{type:Schema.Types.ObjectId,required:true,immutable:true},
 sequence:{type:Number,required:true,immutable:true},
 action:{type:String,enum:["submitted","accepted","rejected","more_info"],required:true,immutable:true},
 actorId:{type:Schema.Types.ObjectId,required:true,immutable:true},
 rationale:{type:String,default:"",trim:true,maxlength:1000,immutable:true},
 occurredAt:{type:Date,required:true,immutable:true}
},{versionKey:false,strict:true}).index({organizationId:1,evidenceId:1,sequence:1},{unique:true}).index({organizationId:1,actionId:1,occurredAt:-1}));
const appendSupplierEvidenceEvent=async(input:{organizationId:string;actionId:mongoose.Types.ObjectId;evidenceId:mongoose.Types.ObjectId;sequence:number;action:"submitted"|"accepted"|"rejected"|"more_info";actorId:string;rationale:string})=>SupplierActionEvidenceEvent.create({...input,occurredAt:new Date()});

router.get("/supplier-corrective-actions",asyncRoute(async(req,res)=>{
 const parsed=z.object({status:z.enum(["requested","acknowledged","response_submitted","rework_required","verified","closed"]).optional(),supplierId:z.string().regex(/^[a-f\\d]{24}$/i).optional(),page:z.coerce.number().int().min(1).default(1),limit:z.coerce.number().int().min(1).max(100).default(25)}).safeParse(req.query);
 if(!parsed.success)return fail(res,400,"VALIDATION_ERROR","Supplier corrective action filters are invalid");
 const filter:Record<string,unknown>={organizationId:req.session!.organizationId};if(parsed.data.status)filter.status=parsed.data.status;if(parsed.data.supplierId)filter.supplierId=parsed.data.supplierId;
 const [data,total]=await Promise.all([SupplierCorrectiveAction.find(filter).sort({dueAt:1,createdAt:-1}).skip((parsed.data.page-1)*parsed.data.limit).limit(parsed.data.limit).populate("supplierId","code name status").populate("assessmentId","score riskBand status").populate("nonconformanceId","title severity status").populate("ownerId","name email").populate("createdBy","name").lean(),SupplierCorrectiveAction.countDocuments(filter)]);
 res.json({data,pagination:{page:parsed.data.page,limit:parsed.data.limit,total,pages:Math.ceil(total/parsed.data.limit)}});
}));
router.post("/supplier-corrective-actions",permit("owner","admin","quality_manager"),asyncRoute(async(req,res)=>{
 const parsed=z.object({supplierId:z.string().regex(/^[a-f\\d]{24}$/i),assessmentId:z.string().regex(/^[a-f\\d]{24}$/i).optional(),nonconformanceId:z.string().regex(/^[a-f\\d]{24}$/i).optional(),title:z.string().trim().min(5).max(180),finding:z.string().trim().min(15).max(3000),requestedCorrection:z.string().trim().min(15).max(3000),ownerId:z.string().regex(/^[a-f\\d]{24}$/i),dueAt:z.coerce.date(),priority:z.enum(["low","normal","high","critical"]).default("high"),requiredEvidenceCategories:z.array(z.enum(supplierEvidenceCategories)).min(1).max(8)}).refine(v=>v.assessmentId||v.nonconformanceId,{message:"Link a supplier assessment or nonconformance"}).safeParse(req.body);
 if(!parsed.success)return fail(res,400,"VALIDATION_ERROR","Supplier corrective action details or linked finding are invalid");
 const org=req.session!.organizationId,data=parsed.data;
 if(data.dueAt<=new Date())return fail(res,400,"INVALID_DUE_DATE","Supplier response due date must be in the future");
 const [supplier,owner,assessment,issue]=await Promise.all([
  Supplier.findOne({_id:data.supplierId,organizationId:org}),
  User.findOne({_id:data.ownerId,organizationId:org,active:true}),
  data.assessmentId?SupplierAssessment.findOne({_id:data.assessmentId,organizationId:org,supplierId:data.supplierId}):Promise.resolve(null),
  data.nonconformanceId?Nonconformance.findOne({_id:data.nonconformanceId,organizationId:org}):Promise.resolve(null)
 ]);
 if(!supplier||!owner||(data.assessmentId&&!assessment)||(data.nonconformanceId&&!issue))return fail(res,400,"INVALID_REFERENCE_SCOPE","Supplier, assessment, nonconformance and owner must belong to this organization");
 if(issue){if(!issue.lotId)return fail(res,400,"SUPPLIER_ATTRIBUTION_REQUIRED","Linked nonconformance must identify a supplier-linked lot");const lot=await Lot.findOne({_id:issue.lotId,organizationId:org,supplierId:supplier._id}).select("_id");if(!lot)return fail(res,400,"SUPPLIER_ATTRIBUTION_MISMATCH","Linked nonconformance lot must belong to the selected supplier");}
 const requestCode="SCAR-"+randomBytes(5).toString("hex").toUpperCase();
 const item=await SupplierCorrectiveAction.create({...data,requestCode,organizationId:org,createdBy:req.session!.userId,status:"requested",eventSequence:1});
 await appendSupplierActionEvent({organizationId:org,actionId:item._id,sequence:1,action:"requested",fromStatus:null,toStatus:"requested",actorId:req.session!.userId,notes:"Supplier corrective action requested"});
 await recordAudit(req,"supplier_corrective_action.requested","supplier_corrective_action",item._id,{requestCode,supplierId:supplier._id,assessmentId:assessment?._id??null,nonconformanceId:issue?._id??null,ownerId:owner._id});
 res.status(201).json({data:item});
}));

router.get("/supplier-corrective-actions/:id/evidence",asyncRoute(async(req,res)=>{
 if(!mongoose.isValidObjectId(req.params.id))return fail(res,400,"INVALID_ID","Supplier corrective action id is invalid");
 const action=await SupplierCorrectiveAction.findOne({_id:req.params.id,organizationId:req.session!.organizationId}).select("_id requiredEvidenceCategories evidenceCycle");
 if(!action)return fail(res,404,"SUPPLIER_CORRECTIVE_ACTION_NOT_FOUND","Supplier corrective action not found");
 const rows:any[]=await SupplierActionEvidence.find({organizationId:req.session!.organizationId,actionId:action._id}).sort({cycle:-1,category:1,version:-1}).populate("submittedBy","name").populate("reviewerId","name").lean();
 const latest=new Map<string,number>();
 for(const row of rows){const key=String(row.cycle)+":"+row.category;latest.set(key,Math.max(latest.get(key)??0,row.version));}
 const data=rows.map(row=>({...row,isCurrent:row.cycle===action.evidenceCycle&&row.version===latest.get(String(row.cycle)+":"+row.category)}));
 const current=data.filter(row=>row.isCurrent).map(row=>({category:row.category,decision:row.decision}));
 res.json({requiredCategories:action.requiredEvidenceCategories,cycle:action.evidenceCycle,complete:isEvidenceCoverageComplete(action.requiredEvidenceCategories,current),data});
}));
router.post("/supplier-corrective-actions/:id/evidence",permit("owner","admin","quality_manager","facility_manager"),asyncRoute(async(req,res)=>{
 if(!mongoose.isValidObjectId(req.params.id))return fail(res,400,"INVALID_ID","Supplier corrective action id is invalid");
 const parsed=z.object({category:z.enum(supplierEvidenceCategories),evidenceReference:z.string().trim().min(8).max(500).refine(isSecureEvidenceReference)}).safeParse(req.body);
 if(!parsed.success)return fail(res,400,"VALIDATION_ERROR","Evidence category or secure reference is invalid");
 const action=await SupplierCorrectiveAction.findOne({_id:req.params.id,organizationId:req.session!.organizationId});
 if(!action)return fail(res,404,"SUPPLIER_CORRECTIVE_ACTION_NOT_FOUND","Supplier corrective action not found");
 const actor=req.session!.userId,lead=["owner","admin","quality_manager"].includes(req.session!.role);
 if(action.ownerId.toString()!==actor&&!lead)return fail(res,403,"ASSIGNED_OWNER_REQUIRED","Only the assigned action owner or quality leadership may submit evidence");
 if(!["acknowledged","rework_required"].includes(action.status))return fail(res,409,"ACTION_NOT_ACCEPTING_EVIDENCE","Evidence can only be submitted while the action is acknowledged or in rework");
 if(!action.requiredEvidenceCategories.includes(parsed.data.category))return fail(res,400,"UNREQUESTED_EVIDENCE_CATEGORY","Evidence category is not required by the approved corrective-action plan");
 const previous=await SupplierActionEvidence.find({organizationId:action.organizationId,actionId:action._id,cycle:action.evidenceCycle,category:parsed.data.category}).select("version").lean();
 const version=nextEvidenceVersion(previous.map(row=>row.version));
 let item;
 try{item=await SupplierActionEvidence.create({organizationId:action.organizationId,actionId:action._id,cycle:action.evidenceCycle,category:parsed.data.category,version,evidenceReference:parsed.data.evidenceReference,submittedBy:actor,submittedAt:new Date(),decision:"pending",eventSequence:1});}
 catch(error){if(duplicate(error))return fail(res,409,"EVIDENCE_VERSION_CONFLICT","Another evidence version was submitted concurrently; refresh and retry");throw error;}
 await appendSupplierEvidenceEvent({organizationId:action.organizationId.toString(),actionId:action._id,evidenceId:item._id,sequence:1,action:"submitted",actorId:actor,rationale:"Evidence metadata submitted"});
 await recordAudit(req,"supplier_capa_evidence.submitted","supplier_capa_evidence",item._id,{actionId:action._id,category:item.category,cycle:item.cycle,version:item.version});
 res.status(201).json({data:item});
}));
router.patch("/supplier-capa-evidence/:id/review",permit("owner","admin","quality_manager"),asyncRoute(async(req,res)=>{
 if(!mongoose.isValidObjectId(req.params.id))return fail(res,400,"INVALID_ID","Evidence identifier is invalid");
 const parsed=z.object({decision:z.enum(["accepted","rejected","more_info"]),rationale:z.string().trim().min(10).max(1000)}).safeParse(req.body);
 if(!parsed.success)return fail(res,400,"VALIDATION_ERROR","Evidence decision and rationale are required");
 const evidence=await SupplierActionEvidence.findOne({_id:req.params.id,organizationId:req.session!.organizationId});
 if(!evidence)return fail(res,404,"EVIDENCE_NOT_FOUND","Evidence submission not found");
 if(evidence.decision!=="pending")return fail(res,409,"EVIDENCE_ALREADY_REVIEWED","Evidence decision is already recorded");
 const action=await SupplierCorrectiveAction.findOne({_id:evidence.actionId,organizationId:req.session!.organizationId});
 if(!action)return fail(res,404,"SUPPLIER_CORRECTIVE_ACTION_NOT_FOUND","Supplier corrective action not found");
 const actor=req.session!.userId;
 if(!isIndependentEvidenceReviewer({submitterId:evidence.submittedBy.toString(),requesterId:action.createdBy.toString(),ownerId:action.ownerId.toString(),reviewerId:actor}))return fail(res,403,"INDEPENDENT_REVIEW_REQUIRED","Reviewer must be independent of evidence submitter, request creator and assigned owner");
 if(evidence.cycle!==action.evidenceCycle)return fail(res,409,"EVIDENCE_CYCLE_SUPERSEDED","Evidence belongs to an earlier rework cycle");
 const latest=await SupplierActionEvidence.findOne({organizationId:action.organizationId,actionId:action._id,cycle:evidence.cycle,category:evidence.category}).sort({version:-1}).select("_id");
 if(!latest||!latest._id.equals(evidence._id))return fail(res,409,"EVIDENCE_VERSION_SUPERSEDED","A newer evidence version must be reviewed instead");
 const updated=await SupplierActionEvidence.findOneAndUpdate({_id:evidence._id,organizationId:action.organizationId,decision:"pending",eventSequence:evidence.eventSequence},{$set:{decision:parsed.data.decision,reviewerId:actor,reviewedAt:new Date(),rationale:parsed.data.rationale},$inc:{eventSequence:1}},{new:true,runValidators:true});
 if(!updated)return fail(res,409,"CONCURRENT_UPDATE","Evidence changed; refresh and retry");
 await appendSupplierEvidenceEvent({organizationId:action.organizationId.toString(),actionId:action._id,evidenceId:updated._id,sequence:updated.eventSequence,action:parsed.data.decision,actorId:actor,rationale:parsed.data.rationale});
 await recordAudit(req,"supplier_capa_evidence.reviewed","supplier_capa_evidence",updated._id,{actionId:action._id,decision:updated.decision,cycle:updated.cycle,version:updated.version});
 res.json({data:updated});
}));
router.get("/supplier-capa-evidence/:id/events",asyncRoute(async(req,res)=>{
 if(!mongoose.isValidObjectId(req.params.id))return fail(res,400,"INVALID_ID","Evidence identifier is invalid");
 const item=await SupplierActionEvidence.findOne({_id:req.params.id,organizationId:req.session!.organizationId}).select("_id actionId");
 if(!item)return fail(res,404,"EVIDENCE_NOT_FOUND","Evidence submission not found");
 const data=await SupplierActionEvidenceEvent.find({organizationId:req.session!.organizationId,evidenceId:item._id}).sort({sequence:1}).populate("actorId","name").lean();
 res.json({data});
}));
router.get("/supplier-corrective-actions/:id/events",asyncRoute(async(req,res)=>{
 if(!mongoose.isValidObjectId(req.params.id))return fail(res,400,"INVALID_ID","Supplier corrective action id is invalid");
 const item=await SupplierCorrectiveAction.findOne({_id:req.params.id,organizationId:req.session!.organizationId}).select("_id");if(!item)return fail(res,404,"SUPPLIER_CORRECTIVE_ACTION_NOT_FOUND","Supplier corrective action not found");
 const events=await SupplierCorrectiveActionEvent.find({organizationId:req.session!.organizationId,actionId:item._id}).sort({sequence:1}).populate("actorId","name").lean();res.json({data:events});
}));
router.patch("/supplier-corrective-actions/:id/status",permit("owner","admin","quality_manager","facility_manager"),asyncRoute(async(req,res)=>{
 if(!mongoose.isValidObjectId(req.params.id))return fail(res,400,"INVALID_ID","Supplier corrective action id is invalid");
 const parsed=z.object({status:z.enum(["acknowledged","response_submitted","verified","rework_required","closed"]),responseSummary:z.string().trim().max(3000).optional(),evidenceReferences:z.array(evidenceRef).max(10).optional(),notes:z.string().trim().min(5).max(2000).optional()}).safeParse(req.body);
 if(!parsed.success)return fail(res,400,"VALIDATION_ERROR","Supplier corrective action update is invalid");
 const item=await SupplierCorrectiveAction.findOne({_id:req.params.id,organizationId:req.session!.organizationId});if(!item)return fail(res,404,"SUPPLIER_CORRECTIVE_ACTION_NOT_FOUND","Supplier corrective action not found");
 const actor=req.session!.userId,next=parsed.data.status as SupplierActionStatus,previous=item.status as SupplierActionStatus;
 if(!canTransitionSupplierAction(previous,next))return fail(res,409,"INVALID_ACTION_TRANSITION","Supplier corrective action transition is not permitted");
 if(next==="acknowledged"&&item.ownerId.toString()!==actor&&!["owner","admin","quality_manager"].includes(req.session!.role))return fail(res,403,"ASSIGNED_OWNER_REQUIRED","Only the assigned owner or quality leadership may acknowledge this request");
 if(next==="response_submitted"&&item.ownerId.toString()!==actor&&!["owner","admin","quality_manager"].includes(req.session!.role))return fail(res,403,"ASSIGNED_OWNER_REQUIRED","Only the assigned owner or quality leadership may record a supplier response");
 if(next==="response_submitted"){
  if(item.requiredEvidenceCategories?.length){
   if((parsed.data.responseSummary??item.responseSummary).trim().length<20)return fail(res,400,"RESPONSE_SUMMARY_REQUIRED","A substantive supplier response summary is required");
   const evidenceRows=await SupplierActionEvidence.find({organizationId:item.organizationId,actionId:item._id,cycle:item.evidenceCycle}).sort({category:1,version:-1}).select("category version decision").lean();
   const latest=new Map<string,{category:string;decision:"pending"|"accepted"|"rejected"|"more_info"}>();
   for(const row of evidenceRows)if(!latest.has(row.category))latest.set(row.category,{category:row.category,decision:row.decision as "pending"|"accepted"|"rejected"|"more_info"});
   if(!isEvidenceCoverageComplete(item.requiredEvidenceCategories,Array.from(latest.values())))return fail(res,409,"EVIDENCE_VERIFICATION_INCOMPLETE","Every required evidence category must have a current independently accepted version");
  }else if(!hasSupplierResponseEvidence({summary:parsed.data.responseSummary??item.responseSummary,evidenceReferences:parsed.data.evidenceReferences??item.evidenceReferences}))return fail(res,400,"RESPONSE_EVIDENCE_REQUIRED","A substantive response summary and approved evidence pointer are required");
 }
 if(next==="verified"&&!canVerifySupplierAction({status:previous,createdBy:item.createdBy.toString(),ownerId:item.ownerId.toString(),actorId:actor}))return fail(res,403,"INDEPENDENT_REVIEW_REQUIRED","Requester and assigned owner cannot verify the supplier response");
 if(next==="verified"&&!parsed.data.notes)return fail(res,400,"VERIFICATION_NOTES_REQUIRED","Independent verification notes are required");
 if(next==="closed"&&!["owner","admin","quality_manager"].includes(req.session!.role))return fail(res,403,"QUALITY_LEADERSHIP_REQUIRED","Only quality leadership may close a verified request");
 const set:Record<string,unknown>={status:next};if(next==="response_submitted"){set.responseSummary=parsed.data.responseSummary;set.evidenceReferences=parsed.data.evidenceReferences;set.responseSubmittedAt=new Date();}if(next==="verified"){set.reviewedBy=new mongoose.Types.ObjectId(actor);set.reviewedAt=new Date();set.reviewNotes=parsed.data.notes;}if(next==="rework_required")set.reviewNotes=parsed.data.notes??"Further supplier action required";
 const updated=await SupplierCorrectiveAction.findOneAndUpdate({_id:item._id,organizationId:req.session!.organizationId,status:previous,eventSequence:item.eventSequence,...(["owner","admin","quality_manager"].includes(req.session!.role)?{}:{ownerId:item.ownerId})},{$set:{...set,...(next==="rework_required"?{evidenceCycle:(item.evidenceCycle??1)+1}:{})},$inc:{eventSequence:1}},{new:true,runValidators:true});
 if(!updated)return fail(res,409,"CONCURRENT_UPDATE","Supplier corrective action changed; refresh and retry");
 await appendSupplierActionEvent({organizationId:item.organizationId.toString(),actionId:item._id,sequence:updated.eventSequence,action:next,fromStatus:previous,toStatus:next,actorId:actor,notes:parsed.data.notes??parsed.data.responseSummary??"Status updated"});
 await recordAudit(req,"supplier_corrective_action.status_changed","supplier_corrective_action",item._id,{fromStatus:previous,toStatus:next,requestCode:item.requestCode});
 res.json({data:updated});
}));

router.get("/supplier-corrective-actions/aging",asyncRoute(async(req,res)=>{
 const parsed=z.object({
  status:z.enum(["requested","acknowledged","response_submitted","rework_required","verified","closed"]).optional(),
  priority:z.enum(["low","normal","high","critical"]).optional(),
  supplierId:z.string().regex(/^[a-f\\d]{24}$/i).optional()
 }).strict().safeParse(req.query);
 if(!parsed.success)return fail(res,400,"VALIDATION_ERROR","Supplier action status, priority or supplier filter is invalid");
 const filter:Record<string,unknown>={organizationId:req.session!.organizationId};
 if(parsed.data.status)filter.status=parsed.data.status;
 if(parsed.data.priority)filter.priority=parsed.data.priority;
 if(parsed.data.supplierId)filter.supplierId=parsed.data.supplierId;
 const items=await SupplierCorrectiveAction.find(filter).select("requestCode supplierId title priority status dueAt createdAt").sort({dueAt:1,createdAt:1,_id:1}).limit(1001).populate("supplierId","code name").lean();
 if(items.length>1000)return fail(res,422,"REPORT_TOO_LARGE","More than 1,000 supplier actions match; narrow the filters");
 const now=new Date();
 const rows=items.map((item:any)=>{
  const due=classifySupplierActionDue({status:item.status as SupplierActionLifecycle,dueAt:item.dueAt,createdAt:item.createdAt},now);
  const supplier=item.supplierId as {code?:string;name?:string}|null;
  return {requestCode:item.requestCode,title:item.title,supplier:supplier?{code:supplier.code,name:supplier.name}:null,priority:item.priority,status:item.status,dueAt:item.dueAt,createdAt:item.createdAt,...due};
 });
 res.json({
  summary:summarizeSupplierActionAging(items.map((item:any)=>({status:item.status as SupplierActionLifecycle,dueAt:item.dueAt,createdAt:item.createdAt})),now),
  asOf:now.toISOString(),
  data:rows,
  definitions:{overdue:"Open request dueAt is at or before asOf",dueSoon:"Open request due within 72 hours",ageing:"Elapsed whole days since createdAt; 30/60/90-day buckets count open requests only"}
 });
}));
