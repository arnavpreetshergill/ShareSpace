const mongoose = require('mongoose');
const schema = new mongoose.Schema({
  owner:{type:mongoose.Schema.Types.ObjectId,ref:'User',required:true,index:true}, title:{type:String,required:true,trim:true,maxlength:120},
  description:{type:String,required:true,trim:true,maxlength:3000}, category:{type:String,required:true,trim:true}, images:[String],
  condition:{type:String,required:true,enum:['New','Like new','Good','Fair']}, community:{type:String,required:true,trim:true,index:true},
  locality:{type:String,required:true,trim:true}, location:{type:{type:String,enum:['Point']},coordinates:{type:[Number],default:undefined}},
  maxDuration:{type:Number,required:true,min:1,max:365,validate:{validator:Number.isInteger,message:'Borrowing duration must be a whole number of days.'}}, replacementCost:{type:Number,min:0},
  manualAvailability:{type:String,enum:['available','unavailable'],default:'available'}, pickupInstructions:{type:String,default:'',maxlength:500}, deletedAt:{type:Date,default:null}
},{timestamps:true});
schema.index({location:'2dsphere'}); schema.index({title:'text',description:'text'}); schema.index({category:1,createdAt:-1});
module.exports=mongoose.model('Item',schema);
