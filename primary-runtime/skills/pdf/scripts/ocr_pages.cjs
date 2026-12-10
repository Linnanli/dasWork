const { readdir, writeFile } = require('node:fs/promises')
const { join } = require('node:path')
const { createWorker, OEM } = require('tesseract.js')

async function main() {
  const [languageList, directory] = process.argv.slice(2)
  const worker = await createWorker(languageList, OEM.LSTM_ONLY, {
    langPath: join(__dirname, '..', 'resources'),
    cacheMethod: 'none',
  })
  try {
    const images = (await readdir(directory)).filter((name) => /^page-\d+\.png$/.test(name))
    for (const name of images) {
      const image = join(directory, name)
      const { data } = await worker.recognize(image, { pdfTextOnly: true }, { pdf: true })
      await writeFile(`${image}.pdf`, data.pdf)
    }
  } finally {
    await worker.terminate()
  }
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
