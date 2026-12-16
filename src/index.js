#!/usr/bin/env node

const { exec } = require('child_process');

async function getCarbonIntensity(zone) {
  const simulatedIntensity = Math.floor(Math.random() * 250) + 20;
  console.log(`[EcoCron] Zone : ${zone} | Intensité actuelle : ${simulatedIntensity} gCO₂/kWh`);
  return simulatedIntensity;
}

async function run() {
  const threshold = parseInt(process.env.MAX_CARBON || '100', 10);
  const zone = process.env.ZONE || 'FR';
  const command = process.env.CMD || 'echo "Tâche exécutée avec succès !"';

  const currentIntensity = await getCarbonIntensity(zone);

  if (currentIntensity <= threshold) {
    console.log(`[EcoCron] ✅ Seuil respecté (<= ${threshold}). Lancement de la tâche...`);
    exec(command, (error, stdout, stderr) => {
      if (error) {
        console.error(`Erreur : ${error.message}`);
        return;
      }
      if (stderr) console.error(stderr);
      console.log(stdout);
    });
  } else {
    console.log(`[EcoCron] ⏳ Intensité trop élevée (> ${threshold}). Nouvelle vérification dans 15 min...`);
  }
}

run();
