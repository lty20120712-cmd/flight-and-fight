'use strict';
importScripts('engine.js','ai.js','tactics.js','strategy.js');
self.onmessage = ({data:{state,method,level,arg}}) => {
  self.postMessage(self.FXQ.Strategy.decide(state,method,level,arg));
};
