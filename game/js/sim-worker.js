'use strict';
importScripts('engine.js', 'ai.js', 'tactics.js', 'strategy.js', 'sim.js');
self.onmessage = ({ data: job }) => {
  try { self.postMessage({ game: self.FXQ.Sim.play(job) }); }
  catch (err) { self.postMessage({ error: String((err && err.message) || err), job }); }
};
