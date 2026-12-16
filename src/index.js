#!/usr/bin/env node

const { exec } = require('child_process');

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

function estimateCarbonIntensity(zone) {
  const hour = new Date().getHours();
  const baseByZone = {
    FR: 55,
    DE: 320,
    GB: 180,
    US: 350,
  };
  const base = baseByZone[String(zone).toUpperCase()] || 200;
  const peakFactor = hour >= 18 && hour <= 21 ? 1.25 : hour >= 2 && hour <= 5 ? 0.8 : 1.0;
  return Math.round(base * peakFactor);
}

async function getCarbonIntensity(zone, apiUrl) {
  if (apiUrl) {
    try {
      const url = new URL(apiUrl);
      if (!url.searchParams.has('zone')) {
        url.searchParams.set('zone', zone);
      }
      const response = await fetch(url.toString(), {
        signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const data = await response.json();
      const rawValue =
        data.carbonIntensity ??
        data.carbon_intensity ??
        data.intensity ??
        data.value;
      const numericValue = Number(rawValue);
      if (!Number.isFinite(numericValue)) {
        throw new Error('Valeur carbone absente de la réponse JSON');
      }
      return { value: numericValue, source: 'api' };
    } catch (err) {
      console.warn(`[EcoCron] ⚠️ API indisponible (${err.message}). Repli sur l'estimation locale.`);
    }
  }

  return { value: estimateCarbonIntensity(zone), source: 'estimation' };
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
  const maxCarbon = Number(args['max-carbon'] ?? process.env.MAX_CARBON ?? 100);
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
    const { value: intensity, source } = await getCarbonIntensity(zone, apiUrl);

    console.log(
      `[EcoCron] Intensité (${source}) pour ${zone} : ${intensity} gCO₂/kWh (seuil : ${maxCarbon})`
    );

    if (intensity <= maxCarbon || deadlineReached) {
      if (deadlineReached && intensity > maxCarbon) {
        console.log('[EcoCron] ⏰ Délai maximum atteint : exécution forcée de la tâche.');
      } else {
        console.log('[EcoCron] ✅ Condition remplie : lancement de la tâche.');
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
