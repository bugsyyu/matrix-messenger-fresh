// Classic Matrix digital rain on a 2D canvas behind the WebGL scene.
export function startRain(canvas) {
  const ctx = canvas.getContext('2d');
  let cols, drops, fontSize;

  const KATAKANA = 'ｱｲｳｴｵｶｷｸｹｺｻｼｽｾｿﾀﾁﾂﾃﾄﾅﾆﾇﾈﾉﾊﾋﾌﾍﾎﾏﾐﾑﾒﾓﾔﾕﾖﾗﾘﾙﾚﾛﾜﾝ';
  const NUMS    = '0123456789';
  const SYM     = '@#$%&*+=-/<>?:;.';
  const POOL    = (KATAKANA + KATAKANA + NUMS + SYM).split('');

  function resize() {
    canvas.width  = canvas.clientWidth  * devicePixelRatio | 0;
    canvas.height = canvas.clientHeight * devicePixelRatio | 0;
    fontSize = 16 * devicePixelRatio;
    cols  = Math.ceil(canvas.width / fontSize);
    drops = new Float32Array(cols).map(() => Math.random() * -50);
  }
  resize();
  window.addEventListener('resize', resize);

  function frame() {
    ctx.fillStyle = 'rgba(0, 0, 0, 0.08)';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.font = fontSize + 'px ui-monospace, monospace';
    ctx.textBaseline = 'top';
    for (let i = 0; i < cols; i++) {
      const ch = POOL[(Math.random() * POOL.length) | 0];
      const x = i * fontSize;
      const y = drops[i] * fontSize;
      // gradient: head bright, tail dim
      if (Math.random() > 0.97) {
        ctx.fillStyle = '#c0ffc0';
      } else {
        ctx.fillStyle = '#00ff66';
      }
      ctx.fillText(ch, x, y);
      drops[i] += 1;
      if (y > canvas.height && Math.random() > 0.975) {
        drops[i] = Math.random() * -20;
      }
    }
    requestAnimationFrame(frame);
  }
  frame();
}
