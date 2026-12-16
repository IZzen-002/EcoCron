#!/usr/bin/env node

const { exec } = require('child_process');

const RTE_REALTIME_URL =
  'https://odre.opendatasoft.com/api/explore/v2.1/catalog/datasets/eco2mix-national-tr/records?select=date_heure,taux_co2&where=taux_co2%20IS%20NOT%20NULL&order_by=date_heure%20DESC&limit=1';

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token.startsWith('--')) {
      const key = token.slice(2);
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) {
        args[key] = true;
      } else {
        args[key] = next;
        i += 1;
      }
    }
  }
  return args;
}

function parseDurationMs(value, fallbackMs) {
  if (!value) return fallbackMs;
  if (typeof value === 'number') return value;
  const match = String(value).trim().match(/^(\d+(?:\.\d+)?)(ms|s|m|h)?$/i);
  if (!match) return fallbackMs;
  const num = parseFloat(match[1]);
  const unit = (match[2] || 's').toLowerCase();
  const multipliers = {
    ms: 1,
    s: 1000,
    m: 60 * 1000,
    h: 60 * 60 * 1000,
  };
  return Math.round(num * multipliers[unit]);
}

async function fetchRteFranceCarbon() {
  const response = await fetch(RTE_REALTIME_URL, {
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }
  const data = await response.json();
  const record = data?.results?.[0];
  const value = Number(record?.taux_co2);

  if (!record || !Number.isFinite(value)) {
    throw new Error('Donnée taux_co2 introuvable dans la réponse RTE');
  }

  return {
    value,
    timestamp: record.date_heure,
    source: 'RTE éCO2mix (temps réel)',
  };
}

async function fetchCustomApi(zone, apiUrl) {
  const url = new URL(apiUrl);
  if (!url.searchParams.has('zone')) {
    url.searchParams.set('zone', zone);
  }
  const response = await fetch(url.toString(), {
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }
  const data = await response.json();
  const rawValue =
    data.carbonIntensity ??
    data.carbon_intensity ??
    data.taux_co2 ??
    data.intensity ??
    data.value;
  const value = Number(rawValue);

  if (!Number.isFinite(value)) {
    throw new Error('Valeur carbone absente de la réponse JSON');
  }

  return {
    value,
    timestamp: data.datetime || new Date().toISOString(),
    source: 'API personnalisée',
  };
}

async function getCarbonIntensity(zone, apiUrl) {
  if (apiUrl) {
    return fetchCustomApi(zone, apiUrl);
  }
  if (String(zone).toUpperCase() === 'FR') {
    return fetchRteFranceCarbon();
  }
  throw new Error(
    `Zone "${zone}" non supportée sans --api-url. Utilisez --zone FR (temps réel gratuit) ou fournissez --api-url.`
  );
}

function executeCommand(command) {
  return new Promise((resolve, reject) => {
    console.log(`[EcoCron] 🚀 Exécution de : ${command}`);
    exec(command, (error, stdout, stderr) => {
      if (stdout) process.stdout.write(stdout);
      if (stderr) process.stderr.write(stderr);
      if (error) {
        reject(error);
        return;
      }
      resolve();
    });
  });
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function run() {
  const args = parseArgs(process.argv.slice(2));

  const zone = String(args.zone || process.env.ZONE || 'FR');
  const maxCarbon = Number(args['max-carbon'] ?? process.env.MAX_CARBON ?? 60);
  const command = String(
    args.cmd || process.env.CMD || 'echo "Tâche exécutée avec succès par EcoCron !"'
  );
  const intervalMs = parseDurationMs(args.interval || process.env.INTERVAL, 15 * 60 * 1000);
  const maxDelayMs = args['max-delay']
    ? parseDurationMs(args['max-delay'], null)
    : process.env.MAX_DELAY
      ? parseDurationMs(process.env.MAX_DELAY, null)
      : null;
  const once = Boolean(args.once);
  const apiUrl = args['api-url'] || process.env.CARBON_API_URL || '';

  const deadline = maxDelayMs ? Date.now() + maxDelayMs : null;

  console.log(
    `[EcoCron] Démarrage | Zone: ${zone} | Seuil max: ${maxCarbon} gCO₂/kWh | Intervalle: ${Math.round(intervalMs / 1000)}s`
  );

  while (true) {
    const now = Date.now();
    const deadlineReached = deadline !== null && now >= deadline;

    let reading;
    try {
      reading = await getCarbonIntensity(zone, apiUrl);
    } catch (err) {
      console.error(`[EcoCron] ❌ Impossible de récupérer les données réelles : ${err.message}`);
      if (once) {
        process.exitCode = 1;
        break;
      }
      console.log(`[EcoCron] ⏳ Nouvelle tentative dans ${Math.round(intervalMs / 1000)}s...`);
      await sleep(intervalMs);
      continue;
    }

    console.log(
      `[EcoCron] Relevé ${reading.source} (${reading.timestamp}) : ${reading.value} gCO₂/kWh (seuil : ${maxCarbon})`
    );

    if (reading.value <= maxCarbon || deadlineReached) {
      if (deadlineReached && reading.value > maxCarbon) {
        console.log('[EcoCron] ⏰ Délai maximum atteint : exécution forcée de la tâche.');
      } else {
        console.log('[EcoCron] ✅ Intensité réelle sous le seuil : lancement de la tâche.');
      }

      try {
        await executeCommand(command);
        process.exitCode = 0;
      } catch (err) {
        console.error(`[EcoCron] ❌ Échec de la commande : ${err.message}`);
        process.exitCode = 1;
      }
      break;
    }

    if (once) {
      console.log('[EcoCron] ⏹️ Mode --once activé : arrêt sans attendre.');
      process.exitCode = 2;
      break;
    }

    let waitMs = intervalMs;
    if (deadline !== null) {
      const remaining = deadline - Date.now();
      if (remaining <= 0) {
        continue;
      }
      waitMs = Math.min(intervalMs, remaining);
    }

    console.log(
      `[EcoCron] ⏳ Seuil dépassé. Prochaine vérification dans ${Math.round(waitMs / 1000)}s...`
    );
    await sleep(waitMs);
  }
}

run();
