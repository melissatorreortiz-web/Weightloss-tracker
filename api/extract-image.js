export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }
  const { image, type, mimeType } = req.body || {};
  if (!image) {
    return res.status(400).json({ ok: false, error: 'Falta la imagen' });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(500).json({ ok: false, error: 'Servidor no configurado' });
  }

  const prompts = {
    macros: `Analiza esta captura de pantalla de una app de nutrición (como MyFitnessPal). Extrae, si están visibles: calorías totales (number), proteína en gramos (number), grasa en gramos (number), carbohidratos en gramos (number), y la fecha si aparece en formato YYYY-MM-DD (string o null si no aparece). Responde SOLO con un JSON con exactamente estas claves: calories, protein, fat, carbs, date. Usa null en cualquier valor que no puedas leer con certeza. No inventes números.`,
    weight: `Analiza esta captura de pantalla de una báscula inteligente o app de composición corporal (como Conair o Fitbit). Extrae, si están visibles: peso en kilogramos (number; si ves libras, conviértelo a kg), porcentaje de grasa corporal (number), porcentaje de agua corporal (number), e índice de masa corporal BMI (number). Responde SOLO con un JSON con exactamente estas claves: weight, bodyFat, water, bmi. Usa null en cualquier valor que no puedas leer con certeza. No inventes números.`,
    measurements: `Analiza esta captura de pantalla o foto de medidas corporales tomadas con cinta métrica (en centímetros). Extrae, si están visibles: cuello, hombro, cofre (pecho), cintura, abdomen, cadera, bícep izquierdo, bícep derecho, muslo izquierdo, muslo derecho, pantorrilla izquierda, pantorrilla derecha, y muñeca — todos en centímetros (number; si ves pulgadas, conviértelas a cm). Responde SOLO con un JSON con exactamente estas claves: cuello, hombro, cofre, cintura, abdomen, cadera, bicepI, bicepD, musloI, musloD, pantorrillaI, pantorrillaD, muneca. Usa null en cualquier valor que no puedas leer con certeza. No inventes números.`,
    workout: `Analiza esta captura de pantalla de una app de fitness (como Apple Fitness/Salud, Strava, Nike Run Club, etc.). Extrae, si están visibles: tipo de actividad (string, ej. "Correr", "Yoga", "Ciclismo"), duración en minutos (number), calorías quemadas (number), distancia en kilómetros (number; si ves millas, conviértelas a km), y la fecha si aparece en formato YYYY-MM-DD (string o null si no aparece). Responde SOLO con un JSON con exactamente estas claves: tipo, duracion, calorias, distancia, date. Usa null en cualquier valor que no puedas leer con certeza. No inventes números.`,
    applewatch: `Analiza esta captura de pantalla del resumen de un entrenamiento de Apple Watch (app Fitness/Entrenamiento). Extrae, si están visibles: duración total en minutos (number), calorías activas quemadas (number), y frecuencia cardiaca promedio en latidos por minuto (number). Responde SOLO con un JSON con exactamente estas claves: duracion, calorias, fcPromedio. Usa null en cualquier valor que no puedas leer con certeza. No inventes números.`,
    fasting: `Analiza esta captura de pantalla de una app de ayuno intermitente (como Zero, Fastic, o similar). Extrae, si están visibles: fecha en formato YYYY-MM-DD (string o null), hora de inicio del ayuno en formato de 24 horas HH:MM (string o null), hora en que terminó o terminará el ayuno en formato de 24 horas HH:MM (string o null). Responde SOLO con un JSON con exactamente estas claves: date, startTime, endTime. Usa null en cualquier valor que no puedas leer con certeza. No inventes horas.`,
    nutrients: `Analiza esta captura de pantalla o foto de una etiqueta nutricional o app de nutrición. Extrae, si están visibles: fibra en gramos (number), azúcares en gramos (number), sodio en miligramos (number), colesterol en miligramos (number), potasio en miligramos (number), calcio en miligramos (number), hierro en miligramos (number), vitamina C en miligramos (number), vitamina D en microgramos (number), y la fecha en formato YYYY-MM-DD si aparece (string o null). Responde SOLO con un JSON con exactamente estas claves: fiber, sugar, sodium, cholesterol, potassium, calcium, iron, vitaminC, vitaminD, date. Usa null en cualquier valor que no puedas leer con certeza. No inventes números.`,
    hormones: `Analiza esta foto o captura de un resultado de laboratorio de hormonas. Extrae, si están visibles: estradiol en pg/mL (number), FSH en mIU/mL (number), LH en mIU/mL (number), progesterona en ng/mL (number), testosterona en ng/dL (number), TSH en mIU/L (number), T4 libre en ng/dL (number), T3 libre en pg/mL (number), y la fecha del estudio en formato YYYY-MM-DD si aparece (string o null). Responde SOLO con un JSON con exactamente estas claves: estradiol, fsh, lh, progesterona, testosterona, tsh, t4Libre, t3Libre, date. Usa null en cualquier valor que no puedas leer con certeza. No inventes números.`,
  };
  const prompt = prompts[type] || prompts.macros;

  // Modelos en orden de preferencia: si Google retira uno, se usa el siguiente.
  const MODELS = (process.env.GEMINI_MODELS || 'gemini-3.6-flash,gemini-3.5-flash-lite,gemini-3.8-flash,gemini-flash-latest')
    .split(',').map(m => m.trim()).filter(Boolean);

  const body = JSON.stringify({
    contents: [{
      parts: [
        { text: prompt },
        { inline_data: { mime_type: mimeType || 'image/jpeg', data: image } },
      ],
    }],
    generationConfig: { response_mime_type: 'application/json', thinkingConfig: { thinkingLevel: 'low' } },
  });

  try {
    let geminiRes = null;
    let lastErr = '';
    for (const model of MODELS) {
      try { geminiRes = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
        { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey }, body, signal: AbortSignal.timeout(20000) }
      ); } catch (e) { lastErr = `${model} -> sin respuesta en 20 s`; console.error('[extract-image]', lastErr); geminiRes = null; continue; }
      if (geminiRes.ok) break;
      lastErr = `${model} -> ${geminiRes.status}: ${(await geminiRes.text()).slice(0, 300)}`;
      console.error('[extract-image]', lastErr);
      // Probamos el siguiente modelo si este no existe, fue retirado o está saturado.
      if (![400, 404, 429, 500, 503].includes(geminiRes.status)) break;
      geminiRes = null;
    }

    if (!geminiRes || !geminiRes.ok) {
      return res.status(502).json({ ok: false, error: 'Gemini error: ' + lastErr });
    }

    const data = await geminiRes.json();
    const parts = data?.candidates?.[0]?.content?.parts || [];
    const text = parts.filter(p => p.text && !p.thought).map(p => p.text).join('');
    if (!text) {
      console.error('[extract-image] Respuesta vacía:', JSON.stringify(data).slice(0, 500));
      return res.status(502).json({ ok: false, error: 'No se pudo leer el archivo' });
    }

    let parsed;
    try {
      parsed = JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, ''));
    } catch (e) {
      console.error('[extract-image] JSON inválido:', text.slice(0, 300));
      return res.status(502).json({ ok: false, error: 'Respuesta no interpretable' });
    }

    return res.status(200).json({ ok: true, data: parsed });
  } catch (err) {
    console.error('[extract-image]', err);
    return res.status(500).json({ ok: false, error: 'Error al procesar el archivo: ' + (err?.message || err) });
  }
}
