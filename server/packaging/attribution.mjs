// Writes ATTRIBUTION.txt for the package: ATTRIBUTION.header.txt, then every third-party component that is shipped,
// with the licence and notice files its package carries. Read from what the build actually used, so an added
// dependency cannot be forgotten. Run by Package.targets:  node attribution.mjs <project.assets.json> <web dir> <out>
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const [assetsFile, webDir, outFile] = process.argv.slice(2)
if (!outFile) throw new Error('usage: node attribution.mjs <project.assets.json> <web dir> <out file>')

const LICENCE_FILE = /^(licen[sc]e|notice|copying|third[-_ ]?party[-_ ]?notices)/i
const readText = (file) => readFileSync(file, 'utf8').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').trimEnd()

/** The licence and notice texts of one installed package, including QuestPDF's folder of licences for what it bundles. */
function licenceTexts(dir) {
  const files = readdirSync(dir).filter((name) => LICENCE_FILE.test(name) && statSync(join(dir, name)).isFile())
  const bundled = join(dir, 'ExternalDependencyLicenses')
  if (existsSync(bundled)) files.push(...readdirSync(bundled).map((name) => join('ExternalDependencyLicenses', name)))
  return files.sort().map((name) => `--- ${name.replaceAll('\\', '/')}\n${readText(join(dir, name))}`)
}

function entry(name, version, licence, dir) {
  const texts = licenceTexts(dir)
  return [`${'='.repeat(100)}\n${name} ${version}${licence ? `   (${licence})` : ''}`, ...texts].join('\n\n')
}

// Web: what package-lock.json marks as needed at run time (no "dev" flag) is what Vite can bundle.
function webEntries() {
  const lock = JSON.parse(readFileSync(join(webDir, 'package-lock.json'), 'utf8'))
  return Object.entries(lock.packages)
    .filter(([path, info]) => path.startsWith('node_modules/') && !info.dev && existsSync(join(webDir, path)))
    .map(([path, info]) => entry(path.split('node_modules/').at(-1), info.version, info.license, join(webDir, path)))
}

// .NET: the NuGet packages the API restored, plus the runtime packs a self-contained publish copies into the exe.
function dotnetEntries() {
  const assets = JSON.parse(readFileSync(assetsFile, 'utf8'))
  const folders = Object.keys(assets.packageFolders)

  const packages = Object.entries(assets.libraries)
    .filter(([, library]) => library.type === 'package')
    .map(([id, library]) => ({ name: id.split('/')[0], version: id.split('/')[1], path: library.path }))

  const runtimePacks = Object.values(assets.project.frameworks)
    .flatMap((framework) => framework.downloadDependencies ?? [])
    .filter((dependency) => /\.app\.runtime\./i.test(dependency.name))
    .map((dependency) => {
      const version = dependency.version.replace(/[[\]() ]/g, '').split(',')[0]
      return { name: dependency.name, version, path: `${dependency.name.toLowerCase()}/${version}` }
    })

  return [...packages, ...runtimePacks].map(({ name, version, path }) => {
    const dir = folders.map((folder) => join(folder, path)).find(existsSync)
    if (!dir) throw new Error(`package folder not found: ${path}`)
    const nuspec = readdirSync(dir).find((file) => file.endsWith('.nuspec'))
    const xml = nuspec ? readText(join(dir, nuspec)) : ''
    const licence = [/<license[^>]*>([^<]+)<\/license>/, /<copyright>([^<]+)<\/copyright>/]
      .map((pattern) => xml.match(pattern)?.[1])
      .filter(Boolean)
      .join('; ')
    return entry(name, version, licence, dir)
  })
}

const header = readText(join(dirname(fileURLToPath(import.meta.url)), 'ATTRIBUTION.header.txt'))
const web = webEntries().sort()
const dotnet = dotnetEntries().sort()
writeFileSync(outFile, [header, ...dotnet, ...web].join('\n\n') + '\n')
console.log(`ATTRIBUTION.txt: ${dotnet.length} .NET and ${web.length} web components`)
