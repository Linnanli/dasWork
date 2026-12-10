# Offline OCR models

The DasWork OCR workflow uses the `4.0.0_best_int` models distributed in
`@tesseract.js-data` version `1.0.0` for each language. They derive from
[Tesseract's tessdata_best models](https://github.com/tesseract-ocr/tessdata_best)
and are licensed under [Apache-2.0](../LICENSE.txt).

| Language | Source | SHA-256 |
| --- | --- | --- |
| Simplified Chinese | [chi_sim.traineddata.gz](https://cdn.jsdelivr.net/npm/@tesseract.js-data/chi_sim@1.0.0/4.0.0_best_int/chi_sim.traineddata.gz) | `b8a23f10c7de500891eb458a8adc9cc58ab7f242f08b7d149f5e9aea4ad5db7c` |
| Traditional Chinese | [chi_tra.traineddata.gz](https://cdn.jsdelivr.net/npm/@tesseract.js-data/chi_tra@1.0.0/4.0.0_best_int/chi_tra.traineddata.gz) | `11fe2610dab05d8a880d02f193ce70203f4c4bbe061b987d5529a2c038a22743` |
| English | [eng.traineddata.gz](https://cdn.jsdelivr.net/npm/@tesseract.js-data/eng@1.0.0/4.0.0_best_int/eng.traineddata.gz) | `45b4cb346724ac1774f1c36f42f182b887bcdb28ebe63e6fff90ac41f3fcff91` |
