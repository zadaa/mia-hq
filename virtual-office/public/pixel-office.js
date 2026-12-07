// 2D Pixel-Art Virtual Office Engine (HTML5 Canvas)
// Walkable Admin ("You") avatar + 5 live animated AI Support Agents at desks

class PixelOffice {
  constructor(canvas, onSelectAgent) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.ctx.imageSmoothingEnabled = false;
    this.onSelectAgent = onSelectAgent;

    this.width = canvas.width;
    this.height = canvas.height;
    this.tick = 0;
    this.selectedAgentId = 'mia';

    // Walkable player ("You")
    this.player = {
      x: 560,
      y: 122,
      targetX: 560,
      targetY: 122,
      speed: 2.8,
      dir: 'down',
      walking: false
    };

    this.keys = {};

    // Desk & Agent positions matching a classic pixel HQ floorplan
    this.desks = [
      { id: 'mia', x: 600, y: 84, w: 124, h: 48, chairColor: '#d99a4e', side: 'top' },
      { id: 'raka', x: 255, y: 178, w: 116, h: 52, chairColor: '#e59a38', side: 'center' },
      { id: 'dina', x: 455, y: 178, w: 116, h: 52, chairColor: '#d45151', side: 'center' },
      { id: 'budi', x: 255, y: 318, w: 116, h: 52, chairColor: '#5c91d9', side: 'center' },
      { id: 'sari', x: 455, y: 318, w: 116, h: 52, chairColor: '#67b868', side: 'center' }
    ];

    this.agentVisuals = {
      mia: {
        name: 'MIA',
        x: 654,
        y: 86,
        hair: '#f2c14e',
        shirt: '#3e7bfa',
        skin: '#f7cfa5',
        status: 'idle',
        bubble: 'Siap bantu 24/7!'
      },
      raka: {
        name: 'Rei',
        x: 312,
        y: 178,
        hair: '#2b2b36',
        shirt: '#54657a',
        skin: '#efc296',
        status: 'idle',
        bubble: 'Standby analisa gambar'
      },
      dina: {
        name: 'Nalan',
        x: 512,
        y: 178,
        hair: '#7a4424',
        shirt: '#2e8b57',
        skin: '#f5cba2',
        status: 'idle',
        bubble: 'Semua sentimen aman'
      },
      budi: {
        name: 'Aldi',
        x: 312,
        y: 318,
        hair: '#1f1d2b',
        shirt: '#d9534f',
        skin: '#c98e63',
        status: 'idle',
        bubble: 'Memori DB aktif'
      },
      sari: {
        name: 'Renal',
        x: 512,
        y: 318,
        hair: '#b85028',
        shirt: '#7a4de8',
        skin: '#f2c59b',
        status: 'idle',
        bubble: 'SOP & FAQ siap'
      }
    };

    this.bindEvents();
    this.loop();
  }

  bindEvents() {
    window.addEventListener('keydown', (e) => {
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
      this.keys[e.key.toLowerCase()] = true;
    });

    window.addEventListener('keyup', (e) => {
      this.keys[e.key.toLowerCase()] = false;
    });

    this.canvas.addEventListener('click', (e) => {
      const rect = this.canvas.getBoundingClientRect();
      const scaleX = this.width / rect.width;
      const scaleY = this.height / rect.height;
      const cx = (e.clientX - rect.left) * scaleX;
      const cy = (e.clientY - rect.top) * scaleY;

      // Check if user clicked on an AI agent
      for (const [id, ag] of Object.entries(this.agentVisuals)) {
        const dist = Math.hypot(cx - ag.x, cy - ag.y);
        if (dist <= 38) {
          this.selectedAgentId = id;
          // Walk player next to selected agent
          this.player.targetX = Math.max(150, Math.min(this.width - 70, ag.x - 52));
          this.player.targetY = Math.max(92, Math.min(this.height - 46, ag.y + 18));
          if (this.onSelectAgent) this.onSelectAgent(id);
          return;
        }
      }

      // Otherwise walk to clicked floor tile
      this.player.targetX = Math.max(148, Math.min(this.width - 42, cx));
      this.player.targetY = Math.max(88, Math.min(this.height - 34, cy));
    });
  }

  updateAgents(agentsData) {
    if (!Array.isArray(agentsData)) return;
    for (const a of agentsData) {
      if (this.agentVisuals[a.id]) {
        this.agentVisuals[a.id].name = a.name || this.agentVisuals[a.id].name;
        this.agentVisuals[a.id].status = a.status || 'idle';
        this.agentVisuals[a.id].bubble = a.bubble || '';
        this.agentVisuals[a.id].kpiScore = a.kpi ? Number(a.kpi.score || 0) : 0;
      }
    }
  }

  setSelectedAgent(id) {
    if (this.agentVisuals[id]) {
      this.selectedAgentId = id;
    }
  }

  updatePlayer() {
    let dx = 0;
    let dy = 0;
    if (this.keys['w'] || this.keys['arrowup']) dy -= 1;
    if (this.keys['s'] || this.keys['arrowdown']) dy += 1;
    if (this.keys['a'] || this.keys['arrowleft']) dx -= 1;
    if (this.keys['d'] || this.keys['arrowright']) dx += 1;

    if (dx !== 0 || dy !== 0) {
      const len = Math.hypot(dx, dy);
      this.player.x = Math.max(46, Math.min(this.width - 36, this.player.x + (dx / len) * this.player.speed));
      this.player.y = Math.max(86, Math.min(this.height - 30, this.player.y + (dy / len) * this.player.speed));
      this.player.targetX = this.player.x;
      this.player.targetY = this.player.y;
      this.player.walking = true;

      // Auto-select nearest agent if standing right next to them
      for (const [id, ag] of Object.entries(this.agentVisuals)) {
        if (Math.hypot(this.player.x - ag.x, this.player.y - ag.y) < 58 && this.selectedAgentId !== id) {
          this.selectedAgentId = id;
          if (this.onSelectAgent) this.onSelectAgent(id);
        }
      }
    } else {
      const tdx = this.player.targetX - this.player.x;
      const tdy = this.player.targetY - this.player.y;
      const dist = Math.hypot(tdx, tdy);
      if (dist > 3) {
        this.player.x += (tdx / dist) * this.player.speed;
        this.player.y += (tdy / dist) * this.player.speed;
        this.player.walking = true;
      } else {
        this.player.walking = false;
      }
    }
  }

  drawRect(x, y, w, h, fill, stroke = null) {
    const ctx = this.ctx;
    ctx.fillStyle = fill;
    ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 2;
      ctx.strokeRect(Math.round(x) + 1, Math.round(y) + 1, Math.round(w) - 2, Math.round(h) - 2);
    }
  }

  drawPlant(x, y) {
    this.drawRect(x - 10, y + 6, 20, 14, '#c46f3b', '#6b381b');
    this.drawRect(x - 14, y - 8, 14, 14, '#3aa346');
    this.drawRect(x, y - 10, 14, 16, '#2f8c3a');
    this.drawRect(x - 6, y - 16, 12, 12, '#4cc459');
  }

  drawBookshelf(x, y) {
    this.drawRect(x, y, 92, 50, '#b57b42', '#5c3b1c');
    this.drawRect(x + 6, y + 6, 80, 16, '#4a2e14');
    this.drawRect(x + 6, y + 26, 80, 16, '#4a2e14');
    const colors = ['#e05252', '#4c8bf5', '#52c46a', '#f2c14e', '#a962e8', '#e67e22'];
    for (let i = 0; i < 6; i++) {
      this.drawRect(x + 10 + i * 12, y + 8, 9, 13, colors[i % colors.length]);
      this.drawRect(x + 10 + i * 12, y + 28, 9, 13, colors[(i + 2) % colors.length]);
    }
  }

  drawVendingMachine(x, y) {
    this.drawRect(x, y, 42, 62, '#c0392b', '#5e1710');
    this.drawRect(x + 6, y + 6, 30, 32, '#22313f', '#121a24');
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) {
        this.drawRect(x + 9 + c * 9, y + 10 + r * 9, 6, 6, ['#52d681', '#5dade2', '#f4d03f'][(r + c) % 3]);
      }
    }
    this.drawRect(x + 8, y + 44, 26, 10, '#17202a');
  }

  drawWaterCooler(x, y) {
    this.drawRect(x - 14, y + 4, 28, 30, '#d8dee9', '#5a667a');
    this.drawRect(x - 12, y - 18, 24, 24, '#6ec5f2', '#2f7299');
    this.drawRect(x - 8, y - 14, 6, 14, '#a6e0ff');
    this.drawRect(x - 6, y + 14, 4, 6, '#e74c3c');
    this.drawRect(x + 2, y + 14, 4, 6, '#3498db');
  }

  drawSofa(x, y) {
    // Blue L-shaped lounge sofa in bottom right
    this.drawRect(x, y, 106, 40, '#4482a8', '#22455c');
    this.drawRect(x + 66, y - 44, 40, 84, '#4482a8', '#22455c');
    this.drawRect(x + 6, y + 6, 56, 26, '#5ea1c9');
    this.drawRect(x + 72, y - 38, 26, 70, '#5ea1c9');
  }

  drawDesk(desk) {
    // Chair behind desk
    this.drawRect(desk.x + desk.w / 2 - 16, desk.y + desk.h - 4, 32, 20, desk.chairColor, '#402614');
    // Desk top
    this.drawRect(desk.x, desk.y, desk.w, desk.h, '#d69c5c', '#5c3c1b');
    // Desk legs
    this.drawRect(desk.x + 6, desk.y + desk.h, 8, 12, '#694622');
    this.drawRect(desk.x + desk.w - 14, desk.y + desk.h, 8, 12, '#694622');

    // Monitor
    const mx = desk.x + desk.w / 2 - 18;
    const my = desk.y + 8;
    this.drawRect(mx, my, 36, 22, '#2d3748', '#111622');
    const ag = this.agentVisuals[desk.id];
    const screenColor = ag?.status === 'alert'
      ? (Math.floor(this.tick / 18) % 2 === 0 ? '#ff4f6d' : '#7a1c2d')
      : ag?.status === 'working'
        ? '#45f282'
        : '#6ca0dc';
    this.drawRect(mx + 3, my + 3, 30, 15, screenColor);
    // Tiny code/chat lines on monitor
    this.drawRect(mx + 6, my + 6, 16, 2, '#142033');
    this.drawRect(mx + 6, my + 10, 22, 2, '#142033');
    // Monitor stand
    this.drawRect(mx + 14, my + 22, 8, 5, '#1a202c');
  }

  drawCharacter(x, y, opts) {
    const ctx = this.ctx;
    const bob = opts.animating ? Math.sin(this.tick * 0.16) * 2.5 : Math.sin(this.tick * 0.05) * 1;
    const cy = Math.round(y + bob);

    // Selection glow ring
    if (opts.selected) {
      ctx.beginPath();
      ctx.arc(x, cy, 26, 0, Math.PI * 2);
      ctx.strokeStyle = '#6c3ce9';
      ctx.lineWidth = 3;
      ctx.stroke();
    }

    // White avatar badge circle (matches reference screenshot!)
    ctx.beginPath();
    ctx.arc(x, cy, 21, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.strokeStyle = opts.status === 'alert' ? '#ff4f6d' : opts.status === 'working' ? '#2ee55c' : '#2c3652';
    ctx.lineWidth = 3;
    ctx.stroke();

    // Pixel sprite inside circle
    // Hair
    this.drawRect(x - 8, cy - 13, 16, 8, opts.hair);
    // Face
    this.drawRect(x - 7, cy - 7, 14, 10, opts.skin);
    // Eyes
    this.drawRect(x - 4, cy - 3, 2, 3, '#1a1f2c');
    this.drawRect(x + 2, cy - 3, 2, 3, '#1a1f2c');
    // Shirt / Torso
    this.drawRect(x - 9, cy + 3, 18, 10, opts.shirt);

    // Status dot (top-right of circle)
    if (opts.status) {
      ctx.beginPath();
      ctx.arc(x + 15, cy - 14, 5, 0, Math.PI * 2);
      ctx.fillStyle = opts.status === 'alert' ? '#ff4f6d' : opts.status === 'working' ? '#2ee55c' : '#8b99ba';
      ctx.fill();
      ctx.strokeStyle = '#151b2c';
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    // Nameplate pill below avatar
    ctx.font = 'bold 11px Inter, sans-serif';
    const labelW = Math.max(46, ctx.measureText(opts.name).width + 14);
    this.drawRect(x - labelW / 2, cy + 20, labelW, 18, '#ffffff', '#2d3752');
    ctx.fillStyle = '#151b2c';
    ctx.textAlign = 'center';
    ctx.fillText(opts.name, x, cy + 33);

    // Mini KPI Meter bar directly under nameplate (for AI employees)
    if (typeof opts.kpiScore === 'number') {
      const barW = 48;
      const bx = x - barW / 2;
      const by = cy + 40;
      const pct = Math.max(0, Math.min(100, opts.kpiScore));
      this.drawRect(bx, by, barW, 7, '#13192a', '#2d3752');
      const fillColor = pct >= 70 ? '#2ee55c' : pct >= 35 ? '#f5b942' : '#6f7fa6';
      if (pct > 0) {
        this.drawRect(bx + 1, by + 1, Math.max(3, Math.round(((barW - 2) * pct) / 100)), 5, fillColor);
      }
    }

    // Live speech bubble when working/alert or selected
    if (opts.bubble && (opts.status === 'working' || opts.status === 'alert' || opts.selected)) {
      ctx.font = '600 10px Inter, sans-serif';
      const txt = opts.bubble.length > 26 ? opts.bubble.slice(0, 25) + '…' : opts.bubble;
      const bw = Math.max(76, ctx.measureText(txt).width + 14);
      const bx = Math.max(8, Math.min(this.width - bw - 8, x - bw / 2));
      const by = Math.max(8, cy - 46);
      const bg = opts.status === 'alert' ? '#661729' : '#182138';
      const bd = opts.status === 'alert' ? '#ff4f6d' : '#5e76b8';
      this.drawRect(bx, by, bw, 20, bg, bd);
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.fillText(txt, bx + bw / 2, by + 13);
    }
  }

  render() {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, this.width, this.height);

    // 1. Back wall & Floor tiles
    this.drawRect(0, 0, this.width, 74, '#f0e2c6');
    this.drawRect(0, 70, this.width, 6, '#bda886');

    // Tiled gray office floor
    const tile = 32;
    for (let y = 76; y < this.height; y += tile) {
      for (let x = 0; x < this.width; x += tile) {
        const shade = ((x / tile + y / tile) % 2 === 0) ? '#c9c5bd' : '#c0bbb2';
        this.drawRect(x, y, tile, tile, shade);
      }
    }

    // Left-side private offices / cubicle partitions (like reference screenshot)
    this.drawRect(0, 142, 138, 12, '#e8dac0', '#8f7d60');
    this.drawRect(130, 142, 12, 126, '#e8dac0', '#8f7d60');
    this.drawRect(0, 260, 138, 12, '#e8dac0', '#8f7d60');
    this.drawRect(0, 384, 138, 12, '#e8dac0', '#8f7d60');
    this.drawRect(130, 384, 12, 136, '#e8dac0', '#8f7d60');

    // Small desks inside left cubicles (decorative admin / server rooms)
    this.drawRect(20, 180, 74, 34, '#c78c4e', '#5c3c1b');
    this.drawRect(44, 186, 26, 16, '#2d3748');
    this.drawRect(20, 308, 74, 34, '#c78c4e', '#5c3c1b');
    this.drawRect(44, 314, 26, 16, '#2d3748');
    this.drawRect(20, 424, 74, 34, '#c78c4e', '#5c3c1b');
    this.drawRect(44, 430, 26, 16, '#2d3748');

    // 2. Office Props
    this.drawBookshelf(22, 18);
    this.drawPlant(152, 46);
    this.drawVendingMachine(206, 12);
    this.drawPlant(544, 48);
    this.drawPlant(772, 186);
    this.drawPlant(772, 312);
    this.drawWaterCooler(414, 266);
    this.drawSofa(684, 432);

    // 3. Agent Desks
    for (const d of this.desks) {
      this.drawDesk(d);
    }

    // 4. AI Agents
    for (const [id, ag] of Object.entries(this.agentVisuals)) {
      this.drawCharacter(ag.x, ag.y, {
        name: ag.name,
        hair: ag.hair,
        shirt: ag.shirt,
        skin: ag.skin,
        status: ag.status,
        bubble: ag.bubble,
        kpiScore: typeof ag.kpiScore === 'number' ? ag.kpiScore : 0,
        selected: this.selectedAgentId === id,
        animating: ag.status === 'working' || ag.status === 'alert'
      });
    }

    // 5. Walkable Player ("You")
    this.drawCharacter(this.player.x, this.player.y, {
      name: 'You',
      hair: '#e03c3c', // Red cap like reference screenshot!
      shirt: '#2f6fed',
      skin: '#f7cfa5',
      status: null,
      bubble: '',
      selected: false,
      animating: this.player.walking
    });
  }

  loop() {
    this.tick++;
    this.updatePlayer();
    this.render();
    requestAnimationFrame(() => this.loop());
  }
}

window.PixelOffice = PixelOffice;
