import {search} from './engine.js';

self.onmessage = ({data: {jobId, catalog, profile, query}}) => {
  try {
    const run = search(catalog, profile, query);
    let state = run.next();
    let last = -Infinity;
    while (!state.done) {
      if (performance.now() - last > 120) {
        self.postMessage({jobId, type: 'batch', ...state.value});
        last = performance.now();
      }
      state = run.next();
    }
    self.postMessage({jobId, type: 'done', ...state.value});
  } catch (error) {
    self.postMessage({jobId, type: 'error', message: error.message});
  }
};

