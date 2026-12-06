const crypto=require("node:crypto"),input=process.stdin,output=process.stdout;
if(!input.isTTY||!input.setRawMode){console.error("Use an interactive terminal; password input is hidden.");process.exit(1);}
output.write("Password to hash (input hidden): ");input.setRawMode(true);input.resume();input.setEncoding("utf8");let value="";
input.on("data",chunk=>{for(const char of chunk){if(char==="\u0003"){output.write("\n");process.exit(1);}if(char==="\r"||char==="\n"){input.setRawMode(false);const salt=crypto.randomBytes(16),hash=crypto.scryptSync(value,salt,64);output.write("\n"+"scrypt$"+salt.toString("hex")+"$"+hash.toString("hex")+"\n");process.exit(0);}if(char==="\u007f")value=value.slice(0,-1);else value+=char;}});
