// Кладёт three.module.js в www/lib, чтобы игра работала офлайн внутри APK
import { mkdirSync, copyFileSync } from 'node:fs';

mkdirSync('www/lib', { recursive: true });
copyFileSync('node_modules/three/build/three.module.js', 'www/lib/three.module.js');
console.log('three.module.js → www/lib/');
