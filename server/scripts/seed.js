/* Optional demonstration data. It never clears existing collections. */
require('dotenv').config({ path: require('path').resolve(__dirname, '../../.env') });
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const User = require('../models/User');
const Item = require('../models/Item');
const BorrowRequest = require('../models/BorrowRequest');
const { WantedPost, Review, Conversation, Message } = require('../secondary/models');

async function main() {
  if (!process.env.MONGO_URI) throw new Error('Set MONGO_URI in the root .env file before seeding.');
  require('../config/mongo-dns')();
  await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 10000 });
  const emails = ['aisha@sharespace.demo', 'rohan@sharespace.demo', 'maya@sharespace.demo', 'arjun@sharespace.demo'];
  if (await User.exists({ email: { $in: emails } })) throw new Error('Demo accounts already exist. Seed stopped without modifying existing records.');
  const password = await bcrypt.hash('ShareSpace123!', 12);
  const users = await User.insertMany([
    { name: 'Aisha Patel', email: emails[0], password, community: 'Greenfield University', locality: 'Maple Hostel' },
    { name: 'Rohan Mehta', email: emails[1], password, community: 'Greenfield University', locality: 'Oak Hostel' },
    { name: 'Maya Shah', email: emails[2], password, community: 'Greenfield University', locality: 'Maple Hostel' },
    { name: 'Arjun Rao', email: emails[3], password, community: 'Riverside Society', locality: 'Block B' }
  ]);
  const examples = [
    ['Scientific calculator','Calculators','A reliable scientific calculator for exams and coursework.',0],
    ['Arduino Uno starter kit','Electronics','Microcontroller, sensors and cables for prototyping.',1],
    ['Digital multimeter','Tools and equipment','Measures voltage, current and resistance.',2],
    ['Badminton racket','Sports equipment','A lightweight racket ready for a friendly match.',0],
    ['Engineering mathematics textbook','Books and stationery','A useful reference for first-year engineering.',1],
    ['Screwdriver set','Tools and equipment','A compact set for small repairs.',3],
    ['HDMI cable','Electronics','Two metre cable for connecting a laptop to a display.',2],
    ['USB-C charger','Electronics','A 65W charger for compatible laptops and phones.',0],
    ['Cricket bat and ball','Sports equipment','A well-loved set for a game in the park.',3],
    ['Breadboard and jumper wires','Laboratory equipment','A breadboard and wires for circuit experiments.',1],
    ['Raspberry Pi','Electronics','A small computer for learning and projects.',2],
    ['Electric drill','Tools and equipment','Cordless drill for occasional household projects.',3],
    ['Desk lamp','Household items','Adjustable lamp for a study desk.',0],
    ['Acoustic guitar','Musical instruments','A beginner-friendly six-string guitar.',1],
    ['Tripod','Other','A compact tripod for photography.',2],
    ['Lab coat','Laboratory equipment','Clean medium-size lab coat.',0],
    ['Notebook bundle','Books and stationery','Spare notebooks for a new semester.',3],
    ['Yoga mat','Sports equipment','A clean mat for indoor workouts.',1]
  ];
  const items = await Item.insertMany(examples.map(([title,category,description,i],n) => ({ owner: users[i]._id, title, category, description, condition: n % 3 ? 'Good' : 'Like new', community: users[i].community, locality: users[i].locality, maxDuration: 7, replacementCost: 500 + n * 100, images: [] })));
  const day = 86400000, now = Date.now();
  const requests = await BorrowRequest.insertMany([
    { item:items[0]._id, owner:users[0]._id, borrower:users[1]._id, status:'approved', active:true, pickupDate:new Date(now-day), borrowingDurationDays:7, returnDate:new Date(now+6*day), approvedAt:new Date(now-2*day) },
    { item:items[1]._id, owner:users[1]._id, borrower:users[2]._id, status:'borrowed', active:true, pickupDate:new Date(now-day), borrowingDurationDays:7, returnDate:new Date(now+6*day), approvedAt:new Date(now-2*day), pickedUpAt:new Date(now-day) },
    { item:items[2]._id, owner:users[2]._id, borrower:users[0]._id, status:'pending', pickupDate:new Date(now+day), borrowingDurationDays:7, returnDate:new Date(now+8*day), message:'Could I borrow this for a class project?' },
    { item:items[3]._id, owner:users[0]._id, borrower:users[1]._id, status:'returned', active:false, pickupDate:new Date(now-9*day), borrowingDurationDays:7, returnDate:new Date(now-2*day), approvedAt:new Date(now-10*day), pickedUpAt:new Date(now-9*day), returnedAt:new Date(now-3*day) }
  ]);
  await WantedPost.create({ user:users[2]._id, title:'Looking for a bicycle pump', description:'I need a pump for a weekend ride.', category:'Sports equipment', community:users[2].community, locality:users[2].locality, requiredDate:new Date(now+5*day), duration:2 });
  await Review.create({ reviewer:users[1]._id, reviewedUser:users[0]._id, request:requests[3]._id, rating:5, comment:'Easy pickup and a great neighbour.' });
  const participants = [users[0]._id,users[1]._id];
  const conversation = await Conversation.create({ participants, item:items[0]._id, pairKey:[String(items[0]._id), ...participants.map(String).sort()].join(':'), request:requests[0]._id });
  await Message.create({ conversation:conversation._id, sender:users[1]._id, content:'Thanks! I can collect it after class.' });
  console.log('Demo data created. Accounts: aisha@sharespace.demo and rohan@sharespace.demo; password: ShareSpace123!');
}
main().catch(error => { console.error('Seed failed:', error.message); process.exitCode = 1; }).finally(() => mongoose.disconnect());
