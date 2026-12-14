import sharp from 'sharp'
import fs from 'node:fs'
for(const name of ['lider',...Array.from({length:9},(_,i)=>'jugador'+(i+1))]){
 const src=(process.argv[2]||'entrega')+'/'+name+'.png'
 const file='src/laminas/'+name+'.webp'
 await sharp(src).resize(name==='lider'?540:500).webp({quality:94}).toFile(file)

}

