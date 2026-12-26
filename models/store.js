const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');const dbPath=process.env.DATA_PATH||path.join(__dirname,'..','data','store.json');const empty=()=>({leads:[],customers:[],campaigns:[],analytics:[],audit:[]});
function ensure(){fs.mkdirSync(path.dirname(dbPath),{recursive:true});if(!fs.existsSync(dbPath))fs.writeFileSync(dbPath,JSON.stringify(empty(),null,2));}
function read(){ensure();return{...empty(),...JSON.parse(fs.readFileSync(dbPath,'utf8'))};}
// Atomic replacement avoids a half-written database after an interrupted write.
function write(db){ensure();const temp=`${dbPath}.${process.pid}.tmp`;fs.writeFileSync(temp,JSON.stringify(db,null,2));fs.renameSync(temp,dbPath);}
function id(prefix){return`${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;}function add(collection,record){const db=read();db[collection].unshift(record);write(db);return record;}function mutate(fn){const db=read();const result=fn(db);write(db);return result;}function audit(action,details={}){return add('audit',{id:id('audit'),action,details,at:new Date().toISOString()});}module.exports={read,write,add,mutate,id,audit,dbPath};
