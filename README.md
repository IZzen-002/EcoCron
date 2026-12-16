# 🌱 EcoCron

**Planifiez vos tâches lourdes quand l'électricité est la plus verte.**

EcoCron est un orchestrateur léger qui retarde l'exécution de vos scripts, builds ou tâches de calcul jusqu'à ce que l'intensité carbone du réseau électrique de votre région passe sous un seuil défini.

## ✨ Fonctionnalités
- **Suivi carbone en temps réel** : Interroge les données du réseau électrique local (gCO₂eq/kWh).
- **Exécution conditionnelle** : Lance votre commande dès que le réseau est propre ou à l'approche d'une deadline maximale.
- **Zéro dépendance lourde** : Fonctionne en CLI ou comme conteneur Docker.

## 🚀 Installation rapide

```bash
git clone [https://github.com/ton-pseudo/ecocron.git](https://github.com/ton-pseudo/ecocron.git)
cd ecocron
npm install
