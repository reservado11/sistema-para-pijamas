import { DatabaseSync } from 'node:sqlite';
import { existsSync, mkdirSync, mkdtempSync, rmSync, copyFileSync, chmodSync, constants } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const home=dirname(fileURLToPath(import.meta.url));
const old=resolve(process.argv[2]??join(home,'..','Pijamas-Local'));
const source=join(old,'datos','pijamas.sqlite');
const targetDir=resolve(process.env.PIJAMAS_DATOS||join(home,'datos'));
const target=join(targetDir,'pijamas.sqlite');
let scratch, input, copy;
try{
 if(!existsSync(source))throw new Error('No encontré datos/pijamas.sqlite en la carpeta anterior. Indica la carpeta anterior como argumento, entre comillas.');
 if(existsSync(target))throw new Error('Esta versión ya tiene una base de datos. No se reemplazó nada. Extrae una copia nueva e importa antes de abrirla.');
 mkdirSync(targetDir,{recursive:true,mode:0o700});
 scratch=mkdtempSync(join(targetDir,'importar-'));
 const file=join(scratch,'pijamas.sqlite');
 input=new DatabaseSync(source,{readOnly:true});
 input.exec('PRAGMA busy_timeout=5000');
 input.prepare('VACUUM INTO ?').run(file);
 try{chmodSync(file,0o600)}catch{}
 copy=new DatabaseSync(file,{readOnly:true});
 const check=copy.prepare('PRAGMA quick_check').get();
 if(Object.values(check)[0]!=='ok')throw new Error('No se pudo comprobar la integridad de la copia.');
 const counts={};
 for(const name of ['users','customers','models','variants','purchases','orders']){
  counts[name]=copy.prepare('SELECT count(*) AS n FROM '+name).get().n;
 }
 if(!counts.users)throw new Error('La copia anterior no tiene cuentas creadas. Verifica que sea la carpeta donde usabas tu sistema.');
 copy.close();copy=null;input.close();input=null;
 copyFileSync(file,target,constants.COPYFILE_EXCL);
 try{chmodSync(target,0o600)}catch{}
 console.log('Datos copiados sin modificar la instalación anterior.');
 console.log('Modelos: '+counts.models+' · Clientes: '+counts.customers+' · Pedidos: '+counts.orders+'.');
 console.log('Puedes iniciar esta versión y entrar con tu usuario y contraseña de siempre.');
}catch(e){
 console.error('No se completó la importación: '+e.message);
 process.exitCode=1;
}finally{
 if(copy)copy.close();
 if(input)input.close();
 if(scratch)rmSync(scratch,{recursive:true,force:true});
}
