const {execFileSync} = require("node:child_process")
const fs = require("node:fs")
const run = (file,args) => execFileSync(file,args,{stdio:"inherit"})
fs.mkdirSync("native/bin",{recursive:true})
const target = process.argv[2] || process.platform
if (target==="darwin") {
  const archs = ["arm64","x86_64"]
  for (const arch of archs) {
    run("xcrun",["swiftc","-O","-swift-version","5","-parse-as-library","-target",arch+"-apple-macosx14.0",
      "native/mac/Bridge.swift","-o","native/bin/bridge-"+arch])
  }
  run("lipo",["-create",...archs.map(arch=>"native/bin/bridge-"+arch),"-output","native/bin/bridge"])
  run("codesign",["--force","--sign","-","native/bin/bridge"])
} else if (target==="win32") {
  run("dotnet",["publish","native/win/Bridge.csproj","-r","win-x64","-c","Release","--self-contained",
    "true","-p:PublishSingleFile=true","-p:EnableWindowsTargeting=true","-p:DebugType=None","-o","native/bin/windows"])
} else {
  throw new Error("Open Skydive supports macOS and Windows.")
}
