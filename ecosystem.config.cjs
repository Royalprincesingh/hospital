const path=require('node:path');
module.exports={apps:[{name:'hospital-os',cwd:path.join(__dirname,'backend'),script:'src/server.js',interpreter:'node',instances:1,exec_mode:'fork',autorestart:true,watch:false,max_memory_restart:'750M',kill_timeout:15000,restart_delay:3000,env:{NODE_ENV:'production'}}]};
