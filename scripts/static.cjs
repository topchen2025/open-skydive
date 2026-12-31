const fs = require("node:fs")
const esbuild = require("esbuild")
fs.mkdirSync("dist/ui",{recursive:true})
for(const file of ["index.html","browser.html","browser.js","annotation.html","annotation.js","style.css","lake.svg","mark.svg","varenna.jpg","como.jpg","ferry.jpg"])
  fs.copyFileSync("src/ui/"+file,"dist/ui/"+file)
esbuild.buildSync({
  entryPoints:["src/ui/main.ts"],outfile:"dist/ui/app.js",
  platform:"browser",bundle:true,target:"chrome130"
})

fs.mkdirSync("dist/ocr",{recursive:true})
for(const code of ["eng","chi_sim"]) {
  const file=code+".traineddata.gz"
  fs.copyFileSync("node_modules/@tesseract.js-data/"+code+"/4.0.0_best_int/"+file,"dist/ocr/"+file)
}
