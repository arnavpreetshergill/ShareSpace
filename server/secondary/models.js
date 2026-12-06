const mongoose = require('mongoose');
const { Schema } = mongoose;
const ref = (model, required = true) => ({ type: Schema.Types.ObjectId, ref: model, required });

const offerSchema = new Schema({ item: ref('Item'), offeredBy: ref('User') }, { timestamps: true });
const wantedSchema = new Schema({
  user: ref('User'), title: { type: String, required: true, trim: true, maxlength: 120 },
  description: { type: String, required: true, trim: true, maxlength: 2000 },
  category: { type: String, required: true, trim: true }, community: { type: String, required: true, trim: true },
  locality: { type: String, required: true, trim: true }, requiredDate: { type: Date, required: true },
  duration: { type: Number, required: true, min: 1, max: 365 },
  status: { type: String, enum: ['open', 'fulfilled', 'closed'], default: 'open' },
  fulfilledRequest: ref('BorrowRequest', false), offers: [offerSchema]
}, { timestamps: true });
wantedSchema.index({ community: 1, status: 1, createdAt: -1 });

const reviewSchema = new Schema({
  reviewer: ref('User'), reviewedUser: ref('User'), request: ref('BorrowRequest'),
  rating: { type: Number, required: true, min: 1, max: 5 }, comment: { type: String, trim: true, maxlength: 1000, default: '' }
}, { timestamps: true });
reviewSchema.index({ request: 1, reviewer: 1 }, { unique: true });
reviewSchema.index({ reviewedUser: 1, createdAt: -1 });

const conversationSchema = new Schema({
  participants: [{ type: Schema.Types.ObjectId, ref: 'User', required: true }], item: ref('Item', false), wanted: ref('WantedPost', false),
  pairKey: { type: String, required: true, unique: true }, request: ref('BorrowRequest', false), lastMessageAt: { type: Date, default: Date.now }
}, { timestamps: true });
conversationSchema.index({ item: 1, participants: 1 });
conversationSchema.index({ wanted: 1, participants: 1 });
const messageSchema = new Schema({ conversation: ref('Conversation'), sender: ref('User'),
  content: { type: String, required: true, trim: true, maxlength: 2000 }, read: { type: Boolean, default: false }
}, { timestamps: true });
messageSchema.index({ conversation: 1, createdAt: 1 });
const notificationSchema = new Schema({ recipient: ref('User'), type: { type: String, required: true },
  message: { type: String, required: true, maxlength: 500 }, entity: { type: Schema.Types.ObjectId },
  read: { type: Boolean, default: false }
}, { timestamps: true });
notificationSchema.index({ recipient: 1, createdAt: -1 });

const model = (name, schema) => mongoose.models[name] || mongoose.model(name, schema);
const WantedPost = model('WantedPost', wantedSchema);
const Review = model('Review', reviewSchema);
const Conversation = model('Conversation', conversationSchema);
const Message = model('Message', messageSchema);
const Notification = model('Notification', notificationSchema);
async function notify(recipient, type, message, entity) {
  if (recipient) return Notification.create({ recipient, type, message, entity });
}
module.exports = { WantedPost, Review, Conversation, Message, Notification, notify };
