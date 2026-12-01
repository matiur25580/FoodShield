import {createHmac,randomBytes,timingSafeEqual,scrypt as scryptCallback} from "node:crypto";
import {promisify} from "node:util";
import {Router,type Request,type Response,type NextFunction} from "express";
import mongoose,{Schema} from "mongoose";
import {z} from "zod";
import {env} from "../config/env.js";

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
