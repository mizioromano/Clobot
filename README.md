# clobot

Androide in realtà aumentata per Quest 3: ascolta, ragiona con Claude e risponde a voce.

Sito: https://mizioromano.github.io/Clobot/

## Come funziona

- `src/avatar.js`: corpo, volto, espressioni, labiale, sguardo, camminata
- `src/body.js`: movimenti liberi: traduce le pose descritte da Claude ([corpo ...]) in rotazioni delle ossa
- `src/face.js`: viso libero: traduce [viso ...] in muscoli di occhi, palpebre, sopracciglia, guance, naso, bocca e lingua, e sceglie l’espressione dal tono delle frasi
- `src/skirt.js`: parte bassa del tubino, simulata, con urti su gambe, mani e pavimento
- `src/look.js`: luci, ombre, grana di pelle e tessuto
- `src/brain.js`: conversazione con Claude (Haiku 5.5 di base, si cambia nelle impostazioni) o con un modello locale, carattere, limiti e memoria
- `src/local.js`: collegamento a un server sulla rete di casa compatibile con le API di OpenAI (Ollama, LM Studio)
- `src/voice.js`: voce Google Chirp 3 HD, ElevenLabs o del dispositivo, ascolto dal browser o da ElevenLabs Scribe
- `src/room.js`: scansione della stanza, percorsi, occlusione dietro mobili e pareti
- `src/main.js`: scena, realtà aumentata, interfaccia

Dopo una modifica in `src/`: `npm install` e `npm run build`, che rigenera `app.js`.

## Chiavi

Il sito è pubblico e non contiene chiavi. Ognuno inserisce le proprie nelle impostazioni: restano nel browser del dispositivo e vanno solo ad Anthropic e al servizio vocale scelto. Non scriverle mai nel codice.
Se scegli Claude Opus 5.6, richiede che Anthropic conservi i dati per 30 giorni.

## Modelli 3D

- Testa, espressioni, denti e ciglia: [ICT-FaceKit](https://github.com/ICT-VGL/ICT-FaceKit), modello statistico da scansioni di persone vere, licenza MIT, © 2020 USC Institute for Creative Technologies (testo in `LICENSE-ICT-FaceKit.txt`). `tools/testa_misure.py` cerca al suo interno il viso che combacia con tre immagini generate con l'IA, che non sono nel repository; da quella frontale viene il colore della pelle. Bulbi oculari e disegno della pelle del corpo: `mpfb.glb` dal progetto [TalkingHead](https://github.com/met4citizen/TalkingHead), creato con MPFB, licenza CC0.
- Corpo, abito e scarpe: stessa base umana CC0, modellati in Blender da `tools/corpo_blender.py`. Le proporzioni slanciate stanno in `tools/figura.py`. La parte bassa dell'abito si muove con la simulazione di `src/skirt.js`.
- Scheletro e animazioni: X Bot di Adobe Mixamo, dagli esempi di [three.js](https://github.com/mrdoob/three.js); del suo modello non resta la superficie. Valgono le condizioni d'uso di Mixamo.
- Si rigenerano in quattro passi (Python con il modulo `bpy`, poi Node). `front.png` è l'immagine frontale del viso; i punti di riferimento nello script valgono solo per quella usata qui. In `<mpfb2>/src/mpfb/data/rigs/standard/` servono anche `rig.mixamo.json` e `weights.mixamo.json`:
  - `python tools/corpo_blender.py mpfb.glb <mpfb2>/src/mpfb/data corpo.npz` (scrive anche `corpo.bin`)
  - `python tools/testa_misure.py <ICT-FaceKit>/FaceXModel face_landmarker.task front.png trequarti.png profilo.png testa.npz` (MediaPipe, in un ambiente a parte)
  - `python tools/volto_blender.py testa.npz mpfb.glb front.png corpo.npz volto.glb` (scrive anche `volto_ombre.bin` e `volto_corpo.png`)
  - `npm run assets -- volto.glb Xbot.glb corpo.bin assets`

## Pubblicazione

GitHub Pages serve il ramo `gh-pages`. Dopo un push su `main`: `git push origin main:gh-pages`.
