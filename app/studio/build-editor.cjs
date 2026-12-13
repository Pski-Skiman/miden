const fs = require('node:fs');
const path = require('node:path');
require('esbuild').buildSync({entryPoints:[path.join(__dirname,'editor-entry.js')],outfile:path.join(__dirname,'vendor/editor.js'),bundle:true,format:'iife',globalName:'SkimanEditor',minify:true,legalComments:'eof'});
require('esbuild').buildSync({entryPoints:[path.join(__dirname,'graph-entry.js')],outfile:path.join(__dirname,'vendor/graph.js'),bundle:true,format:'iife',globalName:'SkimanGraph',minify:true,legalComments:'eof',loader:{'.gif':'dataurl','.png':'dataurl','.svg':'dataurl'}});
fs.copyFileSync(path.join(__dirname,'node_modules/@maxgraph/core/LICENSE'),path.join(__dirname,'vendor/GRAPH-LICENSE.txt'));
const packages=['codemirror','@codemirror/autocomplete','@codemirror/lint','@codemirror/view','@codemirror/state','@codemirror/commands','@codemirror/search','@codemirror/language','@lezer/common','@lezer/highlight','@lezer/lr','style-mod','w3c-keyname','crelt'];
const licenses=[];
for(const name of packages){const root=path.join(__dirname,'node_modules',name);if(!fs.existsSync(root))continue;const pkg=JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8'));const file=['LICENSE','LICENSE.txt','LICENSE.md'].find(f=>fs.existsSync(path.join(root,f)));licenses.push(`${name} ${pkg.version}\n${file?fs.readFileSync(path.join(root,file),'utf8'):'See package metadata for license.'}`);}
fs.writeFileSync(path.join(__dirname,'vendor/THIRD-PARTY-LICENSES.txt'),licenses.join('\n\n==========\n\n'));

require('esbuild').buildSync({entryPoints:[path.join(__dirname,'markdown-entry.js')],outfile:path.join(__dirname,'vendor/markdown.js'),bundle:true,format:'iife',globalName:'MidenMarkdown',minify:true,legalComments:'eof',external:['./mermaid.js']});
require('esbuild').buildSync({entryPoints:[path.join(__dirname,'mermaid-entry.js')],outfile:path.join(__dirname,'vendor/mermaid.js'),bundle:true,format:'esm',minify:true,legalComments:'eof'});
// Keep the licenses of the complete offline Markdown/diagram dependency tree.
const all=[];function scan(dir){for(const item of fs.readdirSync(dir,{withFileTypes:true})){if(!item.isDirectory()||item.name.startsWith('.'))continue;const folder=path.join(dir,item.name);if(item.name.startsWith('@')){scan(folder);continue;}const file=path.join(folder,'package.json');if(!fs.existsSync(file))continue;const pkg=JSON.parse(fs.readFileSync(file));const license=['LICENSE','LICENSE.txt','LICENSE.md','license','license.txt'].find(f=>fs.existsSync(path.join(folder,f)));all.push(`${pkg.name} ${pkg.version} (${pkg.license||'see metadata'})\n${license?fs.readFileSync(path.join(folder,license),'utf8'):''}`);}}scan(path.join(__dirname,'node_modules'));fs.writeFileSync(path.join(__dirname,'vendor/MARKDOWN-LICENSES.txt'),all.join('\n\n==========\n\n'));
