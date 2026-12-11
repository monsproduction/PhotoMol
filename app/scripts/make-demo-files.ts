// Schreibt simulierte ASCII-Spektren für das Demo-Experiment V7 nach ../Demo-Messdaten/ (zum Testen von Drag & Drop).
// Aufruf: npm run demo-files
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DEMO_PIPETTES, demoExperiments, simulateSpectra, spectrumToAscii } from '../src/model/demo.ts'
import { defaultSettings } from '../src/model/factory.ts'

const s = defaultSettings()
s.pipettes = DEMO_PIPETTES
const v7 = demoExperiments(s)[1]
const out = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'Demo-Messdaten')
mkdirSync(out, { recursive: true })
const spectra = simulateSpectra(v7, s, 7)
for (const sp of spectra) {
  const name = `${v7.prefix}-${v7.name}-V${v7.version}-K${sp.cuvetteNo}-${sp.time}min.txt`
  writeFileSync(join(out, name), `# PhotoMol Demo-Spektrum (simuliert)\n# Wellenlaenge/nm\tIntensitaet\n${spectrumToAscii(sp)}`)
}
console.log(`${spectra.length} Dateien in ${out}`)
