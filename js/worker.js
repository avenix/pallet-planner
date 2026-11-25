import { optimize } from './optimizer.js';

self.onmessage = ({ data }) => {
  const result = optimize(data.setup, {
    budgetMs: data.budgetMs,
    onProgress: progress => self.postMessage({ type: 'progress', ...progress }),
  });
  self.postMessage({ type: 'done', result });
};
