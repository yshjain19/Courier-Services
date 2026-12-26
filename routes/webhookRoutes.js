const express=require('express'),c=require('../controllers/webhookController'),r=express.Router();r.get('/',c.verify);r.post('/',c.receive);module.exports=r;
