const mongoose = require('mongoose');
const schema = new mongoose.Schema({
  name:{type:String,required:true,trim:true,maxlength:100}, email:{type:String,required:true,unique:true,lowercase:true,trim:true},
  password:{type:String,required:true,select:false}, community:{type:String,required:true,trim:true,maxlength:100},
  locality:{type:String,required:true,trim:true,maxlength:100}, profileImage:{type:String,default:''}
},{timestamps:true});
schema.set('toJSON',{transform:(_doc,ret)=>{delete ret.password;return ret;}});
module.exports=mongoose.model('User',schema);
