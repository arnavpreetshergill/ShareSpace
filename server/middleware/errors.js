const mongoose=require('mongoose');
function errorHandler(err,req,res,next){console.error(err.message);if(err.code===11000)return res.status(409).json({message:'This record already exists or the resource is already reserved.'});if(err instanceof mongoose.Error.ValidationError||err instanceof mongoose.Error.CastError)return res.status(400).json({message:err.message});if(err.code==='LIMIT_FILE_SIZE')return res.status(400).json({message:'Images must be 5 MB or smaller.'});res.status(err.status||500).json({message:err.status?err.message:'Something went wrong. Please try again.'});}
const asyncHandler=fn=>(req,res,next)=>Promise.resolve(fn(req,res,next)).catch(next);
function fail(status,message){const error=new Error(message);error.status=status;throw error;}
function fields(body,allowed){for(const key of Object.keys(body))if(!allowed.includes(key))fail(400,`Unexpected field: ${key}`);}
module.exports={errorHandler,asyncHandler,fail,fields};
