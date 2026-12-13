/* Drawing helpers for Graph Lab: a labeled grid and lines on a canvas. */
import { fmtNum } from './util.js';

export const R = 10;
const sgn = (n) => (n < 0 ? `− ${fmtNum(-n)}` : `+ ${fmtNum(n)}`);
const minus = (s) => s.replace('-', '−');

export function equation(m, b) {
  if (m === 0) return `y = ${minus(fmtNum(b))}`;
  const mx = m === 1 ? 'x' : m === -1 ? '−x' : `${minus(fmtNum(m))}x`;
  return b === 0 ? `y = ${mx}` : `y = ${mx} ${sgn(b)}`;
}

export function drawGraph(canvas, m, b, target) {
  const g = canvas.getContext('2d');
  const S = canvas.width / (2 * R);
  const X = (x) => (x + R) * S; const Y = (y) => (R - y) * S;
  const line = (mm, bb, color, dash) => {
    g.beginPath(); g.setLineDash(dash || []); g.strokeStyle = color; g.lineWidth = dash ? 3 : 4; g.lineCap = 'round';
    g.moveTo(X(-R), Y(mm * -R + bb)); g.lineTo(X(R), Y(mm * R + bb)); g.stroke(); g.setLineDash([]);
  };
  g.fillStyle = '#fff'; g.fillRect(0, 0, canvas.width, canvas.height);
  g.lineWidth = 1; g.strokeStyle = '#e6e1d2';
  for (let k = -R; k <= R; k++) { g.beginPath(); g.moveTo(X(k), 0); g.lineTo(X(k), canvas.height); g.moveTo(0, Y(k)); g.lineTo(canvas.width, Y(k)); g.stroke(); }
  g.strokeStyle = '#14213d'; g.lineWidth = 2.5; g.beginPath(); g.moveTo(X(0), 0); g.lineTo(X(0), canvas.height); g.moveTo(0, Y(0)); g.lineTo(canvas.width, Y(0)); g.stroke();
  g.fillStyle = '#44506b'; g.font = '600 13px system-ui, sans-serif';
  for (let k = -8; k <= 8; k += 2) {
    if (!k) continue;
    g.textAlign = 'center'; g.textBaseline = 'top'; g.fillText(String(k), X(k), Y(0) + 5);
    g.textAlign = 'right'; g.textBaseline = 'middle'; g.fillText(String(k), X(0) - 6, Y(k));
  }
  if (target) line(target.m, target.b, '#e8456b', [10, 8]);
  line(m, b, '#2f5bff');
  g.fillStyle = '#2f5bff'; g.beginPath(); g.arc(X(0), Y(b), 6, 0, 7); g.fill();
}
