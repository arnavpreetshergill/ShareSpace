const mongoose=require('mongoose');
const schema=new mongoose.Schema({
 item:{type:mongoose.Schema.Types.ObjectId,ref:'Item',required:true}, borrower:{type:mongoose.Schema.Types.ObjectId,ref:'User',required:true,index:true}, owner:{type:mongoose.Schema.Types.ObjectId,ref:'User',required:true,index:true},
 message:{type:String,default:'',maxlength:1000}, status:{type:String,enum:['pending','approved','rejected','borrowed','returned','cancelled'],default:'pending',index:true}, pickupDate:Date, borrowingDurationDays:{type:Number,min:1,max:365}, returnDate:{type:Date,required:true}, approvedAt:Date,pickedUpAt:Date,returnedAt:Date,readyToReturn:{type:Boolean,default:false},active:{type:Boolean,default:false},rejectionReason:{type:String,default:'',maxlength:500}
},{timestamps:true});
schema.index({item:1},{unique:true,partialFilterExpression:{active:true}});
schema.index({item:1,borrower:1},{unique:true,partialFilterExpression:{status:'pending'}});
schema.index({item:1,status:1});
module.exports=mongoose.model('BorrowRequest',schema);
