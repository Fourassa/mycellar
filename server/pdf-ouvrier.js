import { parentPort, workerData } from 'node:worker_threads';
import { pdfListe, pdfPlan } from './pdf.js';

const { genre, zones, bouteilles } = workerData;
parentPort.postMessage(await (genre === 'plan' ? pdfPlan(zones, bouteilles) : pdfListe(bouteilles)));
