/*
 * Config typing drills: a small simulated IOS CLI (createSession) plus task generators.
 *
 * A task is { kind, host, ifs, setup, goals, solution, notes }. Grading runs `solution` on an identical device and
 * compares the two resulting configs, so order, abbreviations and equivalent commands don't matter.
 * Config is stored as { context: { slot: line } }, e.g. { "interface GigabitEthernet0/1": { mode: "switchport mode trunk" } }.
 * Tested by tools/test_config_drill.js.
 */
(function () {
  const CCNA = window.CCNA;
  const rnd = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

  // ---- addresses ----
  const ipInt = (s) => {
    const p = String(s).split(".");
    if (p.length !== 4 || p.some((x) => !/^\d{1,3}$/.test(x) || +x > 255)) return null;
    return p.reduce((n, x) => n * 256 + +x, 0);
  };
  const ipTxt = (n) => [24, 16, 8, 0].map((s) => (n >>> s) & 255).join(".");
  const maskOf = (len) => (len === 0 ? 0 : (0xffffffff << (32 - len)) >>> 0);
  const mask = (len) => ipTxt(maskOf(len));
  const wild = (len) => ipTxt(~maskOf(len) >>> 0);
  const maskLen = (s) => { const n = ipInt(s); for (let l = 0; l <= 32; l++) if (maskOf(l) === n) return l; return -1; };

  // ---- interfaces and VLAN lists ----
  const IF_TYPES = ["GigabitEthernet", "FastEthernet", "Loopback", "Vlan"];
  const ifName = (s) => {
    const m = String(s).match(/^([a-z]+)(\d+(?:\/\d+)*(?:\.\d+)?)$/i);
    const t = m && IF_TYPES.filter((x) => x.toLowerCase().startsWith(m[1].toLowerCase()));
    return t && t.length === 1 ? t[0] + m[2] : null;
  };
  const short = (s) => s.replace("GigabitEthernet", "G").replace("FastEthernet", "F");
  /** "g0/1 - 3, g0/5" -> full names, or null */
  const ifRange = (s) => {
    const out = [];
    for (const part of s.replace(/([a-z])\s+(?=\d)/gi, "$1").split(",")) {
      const m = part.trim().match(/^([a-z]+(?:\d+\/)*)(\d+)(?:\s*-\s*(\S+))?$/i);
      if (!m) return null;
      const end = m[3] === undefined ? m[2] : (m[3].match(/(?:^|\/)(\d+)$/) || [])[1];
      if (end === undefined || +end < +m[2]) return null;
      for (let i = +m[2]; i <= +end; i++) { const n = ifName(m[1] + i); if (!n) return null; out.push(n); }
    }
    return [...new Set(out)];
  };
  const vlanList = (s) => {
    const out = new Set();
    for (const part of s.split(",")) {
      const m = part.match(/^(\d+)(?:-(\d+))?$/);
      if (!m || +m[1] < 1 || +(m[2] || m[1]) > 4094 || +(m[2] || m[1]) < +m[1]) return null;
      for (let v = +m[1]; v <= +(m[2] || m[1]); v++) out.add(v);
    }
    return out;
  };
  const vlanTxt = (set) => {
    const a = [...set].sort((x, y) => x - y), out = [];
    for (let i = 0; i < a.length; ) { let j = i; while (a[j + 1] === a[j] + 1) j++; out.push(i === j ? a[i] : j === i + 1 ? `${a[i]},${a[j]}` : `${a[i]}-${a[j]}`); i = j + 1; }
    return out.join(",") || "none";
  };
  const ALL_VLANS = () => vlanList("1-4094");

  // ---- argument types: raw token -> value, or null if it doesn't fit ----
  const num = (lo, hi) => (s) => (/^\d+$/.test(s) && +s >= lo && +s <= hi ? String(+s) : null);
  const ip = (s) => (ipInt(s) === null ? null : ipTxt(ipInt(s)));
  const ARGS = {
    "<ip>": ip, "<mask>": ip, "<wildcard>": ip, "<interface>": ifName, "<word>": (s) => s,
    "<vlan>": num(1, 4094), "<vlans>": (s) => (vlanList(s) ? s : null),
    "<1-255>": num(1, 255), "<0-255>": num(0, 255), "<1-65535>": num(1, 65535), "<0-4294967295>": num(0, 4294967295), "<1-4294967>": num(1, 4294967),
    "<text>": (s) => s, "<range>": (s) => (ifRange(s) ? s : null),
  };
  const REST = ["<text>", "<range>"]; // swallow the remainder of the line

  // ---- command table ----
  const CMDS = [];
  /** slot: string or fn(args). line: fn(args) (default: the command as written). run(c, args, neg) replaces the default behavior. */
  const cmd = (mode, pat, o = {}) => CMDS.push({ mode, pat: pat.split(" "), ...o });
  // Real IOS words this simulator doesn't run. They keep abbreviations honest ("sp" is ambiguous: speed / spanning-tree).
  const noise = (mode, prefix, words, kinds) => words.split(" ").forEach((w) => cmd(mode, `${prefix}${w}`, { noise: true, kinds }));
  const SWITCH = ["l2", "l3"], L3 = ["l3"], ROUTED = ["router", "l3"];

  cmd("exec", "configure terminal", { run: (c) => { c.go("config"); return "Enter configuration commands, one per line.  End with CNTL/Z."; } });
  cmd("exec", "show running-config", { run: (c) => c.showRun() });
  cmd("exec", "write", { run: () => "Building configuration...\n[OK]" });
  cmd("exec", "write memory", { run: () => "Building configuration...\n[OK]" });
  cmd("exec", "copy running-config startup-config", { run: () => "Building configuration...\n[OK]" });
  cmd("exec", "enable", { run: () => "" });
  cmd("exec", "exit", { run: () => "" });
  noise("exec", "", "clear clock connect debug disable ping reload ssh telnet traceroute");
  noise("exec", "show ", "interfaces ip vlan version startup-config mac spanning-tree");

  ["config", "if", "vlan", "router"].forEach((m) => {
    cmd(m, "end", { run: (c) => { c.go("exec"); } });
    cmd(m, "exit", { run: (c) => { c.go(m === "config" ? "exec" : "config"); } });
  });

  cmd("config", "hostname <word>", { slot: "hostname", run: (c, [n], neg) => {
    if (!neg && !/^[a-z][a-z0-9-]*$/i.test(n)) return "% Hostname contains one or more illegal characters.";
    c.set("hostname", `hostname ${neg ? (c.kind === "router" ? "Router" : "Switch") : n}`);
  } });
  cmd("config", "enable secret <word>", { slot: "secret" });
  cmd("config", "enable password <word>", { slot: "password" });
  cmd("config", "service password-encryption", { slot: "svcenc" });
  cmd("config", "ip routing", { slot: "iprouting", kinds: L3 });
  const enterIf = (c, names) => {
    for (const n of names) {
      const err = c.needIf(n);
      if (err) return err;
    }
    c.go("if", names.map((n) => `interface ${n}`));
  };
  cmd("config", "interface <interface>", { run: (c, [n], neg) => {
    if (!neg) return enterIf(c, [n]);
    if (!/^(Vlan|Loopback)|\./.test(n)) return "% Removal of physical interfaces is not permitted";
    delete c.cfg[`interface ${n}`];
  } });
  cmd("config", "interface range <range>", { run: (c, [r]) => enterIf(c, ifRange(r)) });
  cmd("config", "vlan <vlans>", { kinds: SWITCH, run: (c, [v], neg) => {
    const ids = [...vlanList(v)];
    if (neg) return void ids.forEach((id) => delete c.cfg[`vlan ${id}`]);
    ids.forEach((id) => c.addVlan(id));
    c.go("vlan", ids.map((id) => `vlan ${id}`));
  } });
  cmd("vlan", "name <word>", { slot: "name", run: (c, [n], neg) => {
    if (!neg && c.ctx.length > 1) return "% A VLAN name can only be set for one VLAN at a time";
    c.put("name", neg ? null : `name ${n}`);
  } });

  const addRoute = (c, [net, m, ...rest], neg) => {
    const len = maskLen(m);
    if (len < 0 || ((ipInt(net) & maskOf(len)) >>> 0) !== ipInt(net)) return "%Inconsistent address and mask";
    const ad = /^\d+$/.test(rest[rest.length - 1]) ? rest.pop() : "1";
    const badIf = rest.find((x) => ipInt(x) === null && !c.cfg[`interface ${x}`]);
    if (badIf) return "% Invalid interface";
    const key = `ip route ${net} ${m} ${rest.join(" ")}`;
    c.set(`route:${key}`, neg ? null : key + (ad === "1" ? "" : ` ${ad}`));
  };
  ["<ip>", "<interface>", "<interface> <ip>"].forEach((t) => {
    cmd("config", `ip route <ip> <mask> ${t}`, { kinds: ROUTED, run: addRoute });
    cmd("config", `ip route <ip> <mask> ${t} <1-255>`, { kinds: ROUTED, run: addRoute });
  });
  cmd("config", "router ospf <1-65535>", { kinds: ROUTED, run: (c, [pid], neg) => {
    const k = `router ospf ${pid}`;
    if (neg) return void delete c.cfg[k];
    c.cfg[k] = c.cfg[k] || {};
    c.go("router", [k]);
  } });
  noise("config", "", "aaa access-list banner cdp class-map clock crypto line lldp logging ntp route-map snmp-server spanning-tree username vtp");
  noise("config", "ip ", "access-list default-gateway dhcp domain domain-name http name-server nat ssh");
  noise("config", "router ", "bgp eigrp rip");
  noise("config", "service ", "timestamps");

  // interface mode
  cmd("if", "description <text>", { slot: "desc" });
  cmd("if", "shutdown", { run: (c, a, neg) => c.put("shutdown", neg ? "no shutdown" : "shutdown") });
  ["10", "100", "1000", "auto"].forEach((v) => cmd("if", `speed ${v}`, { slot: "speed", run: (c, a, neg) => c.put("speed", neg || v === "auto" ? null : `speed ${v}`) }));
  ["half", "full", "auto"].forEach((v) => cmd("if", `duplex ${v}`, { slot: "duplex", run: (c, a, neg) => c.put("duplex", neg || v === "auto" ? null : `duplex ${v}`) }));
  cmd("if", "ip address <ip> <mask>", { slot: "ip", run: (c, [a, m], neg) => {
    if (neg) return c.put("ip", null);
    if (c.ctx.some((k) => c.isL2(k))) return "% IP addresses may not be configured on L2 links.";
    if (c.ctx.some((k) => k.includes(".") && !c.cfg[k].encap)) return "% Configuring IP routing on a LAN subinterface is only allowed if that\nsubinterface is already configured as part of an IEEE 802.10, IEEE 802.1Q,\nor ISL vLAN.";
    const len = maskLen(m), host = (ipInt(a) & ~maskOf(Math.max(len, 0))) >>> 0;
    if (len < 1) return `Bad mask ${m} for address ${a}`;
    if (len < 31 && (host === 0 || host === (~maskOf(len) >>> 0))) return `Bad mask /${len} for address ${a}`;
    c.put("ip", `ip address ${a} ${m}`);
  } });
  cmd("if", "ip ospf <1-65535> area <0-4294967295>", { slot: "ospf", kinds: ROUTED, run: (c, [p, a], neg) => {
    c.put("ospf", neg ? null : `ip ospf ${p} area ${a}`);
    if (!neg) c.cfg[`router ospf ${p}`] = c.cfg[`router ospf ${p}`] || {};
  } });
  cmd("if", "ip ospf cost <1-65535>", { slot: "cost", kinds: ROUTED });
  cmd("if", "ip ospf priority <0-255>", { slot: "prio", kinds: ROUTED, run: (c, [n], neg) => c.put("prio", neg || n === "1" ? null : `ip ospf priority ${n}`) });
  const encap = (nat) => (c, [v], neg) => {
    if (!c.ctx.every((k) => k.includes("."))) return "% Invalid input: 802.1Q encapsulation goes on a subinterface (e.g. interface g0/0.10)";
    c.put("encap", neg ? null : `encapsulation dot1Q ${v}${nat ? " native" : ""}`);
  };
  cmd("if", "encapsulation dot1q <vlan>", { slot: "encap", kinds: ["router"], run: encap(false) });
  cmd("if", "encapsulation dot1q <vlan> native", { slot: "encap", kinds: ["router"], run: encap(true) });

  const sw = (pat, o) => cmd("if", `switchport${pat}`, { kinds: SWITCH, ...o });
  sw("", { run: (c, a, neg) => {
    if (c.kind !== "l3") return neg ? "% This is a Layer 2 switch: its ports can't become routed ports" : "";
    c.put("l3", neg ? "no switchport" : null);
    if (!neg) c.put("ip", null);
  } });
  ["access", "trunk", "dynamic auto", "dynamic desirable"].forEach((m) => sw(` mode ${m}`, { slot: "mode", run: (c, a, neg) => {
    if (neg) return c.put("mode", null);
    if (m === "trunk" && c.kind === "l3" && c.ctx.some((k) => !c.cfg[k].tencap)) return 'Command rejected: An interface whose trunk encapsulation is "Auto" can not be configured to "trunk" mode.';
    if (m.startsWith("dynamic") && c.ctx.some((k) => c.cfg[k].nonego)) return "Command rejected: Conflict between 'nonegotiate' and 'dynamic' status on this interface.";
    c.put("mode", `switchport mode ${m}`);
  } }));
  sw(" access vlan <vlan>", { slot: "access", run: (c, [v], neg) => {
    if (neg || v === "1") return c.put("access", null);
    const isNew = c.addVlan(v);
    c.put("access", `switchport access vlan ${v}`);
    return isNew ? `% Access VLAN does not exist. Creating vlan ${v}` : "";
  } });
  ["dot1q", "isl"].forEach((e) => sw(` trunk encapsulation ${e}`, { slot: "tencap", kinds: L3 }));
  sw(" trunk encapsulation negotiate", { slot: "tencap", kinds: L3, run: (c) => c.put("tencap", null) });
  sw(" trunk native vlan <vlan>", { slot: "native", run: (c, [v], neg) => c.put("native", neg || v === "1" ? null : `switchport trunk native vlan ${v}`) });
  ["", "add ", "remove ", "except ", "all", "none"].forEach((op) => {
    const bare = op === "all" || op === "none";
    sw(` trunk allowed vlan ${op}${bare ? "" : "<vlans>"}`, { slot: "allowed", run: (c, [v], neg) => {
      c.ctx.forEach((k) => {
        const cur = c.cfg[k].allowed ? vlanList(c.cfg[k].allowed.split(" ").pop()) || new Set() : ALL_VLANS();
        const l = v ? vlanList(v) : new Set();
        let s = cur;
        if (neg || op === "all") s = ALL_VLANS();
        else if (op === "none" || op === "") s = l;
        else if (op === "add ") l.forEach((x) => s.add(x));
        else { if (op === "except ") s = ALL_VLANS(); l.forEach((x) => s.delete(x)); }
        if (s.size === 4094) delete c.cfg[k].allowed; else c.cfg[k].allowed = `switchport trunk allowed vlan ${vlanTxt(s)}`;
      });
    } });
  });
  sw(" nonegotiate", { slot: "nonego", run: (c, a, neg) => {
    if (!neg && c.ctx.some((k) => !/access|trunk/.test(c.cfg[k].mode || ""))) return "Command rejected: Conflict between 'nonegotiate' and 'dynamic' status on this interface.";
    c.put("nonego", neg ? null : "switchport nonegotiate");
  } });
  noise("if", "", "bandwidth cdp channel-group delay lldp mtu ntp spanning-tree standby");
  noise("if", "ip ", "access-group helper-address nat");
  noise("if", "switchport ", "host port-security protected voice", SWITCH);
  noise("if", "switchport trunk ", "pruning", SWITCH);

  // router ospf mode
  cmd("router", "router-id <ip>", { slot: "rid" });
  cmd("router", "network <ip> <wildcard> area <0-4294967295>", { slot: ([n, w]) => `net:${n} ${w}`, warn: ([, w]) => (maskLen(w) > 0 && maskLen(w) < 32 ? "(Hint: that looks like a subnet mask. OSPF network commands use a wildcard mask.)" : "") });
  cmd("router", "passive-interface default", { run: (c, a, neg) => {
    const s = c.cfg[c.ctx[0]];
    Object.keys(s).filter((k) => /^(pass|act):/.test(k)).forEach((k) => delete s[k]);
    if (!neg) s["pass:default"] = "passive-interface default";
  } });
  cmd("router", "passive-interface <interface>", { run: (c, [i], neg) => {
    if (!c.cfg[`interface ${i}`]) return "% Invalid interface";
    const s = c.cfg[c.ctx[0]], def = !!s["pass:default"];
    delete s[`pass:${i}`]; delete s[`act:${i}`];
    if (neg && def) s[`act:${i}`] = `no passive-interface ${i}`;
    if (!neg && !def) s[`pass:${i}`] = `passive-interface ${i}`;
  } });
  cmd("router", "default-information originate", { slot: "definfo" });
  cmd("router", "default-information originate always", { slot: "definfo" });
  cmd("router", "auto-cost reference-bandwidth <1-4294967>", { slot: "refbw" });
  noise("router", "", "area default-metric distance maximum-paths neighbor redistribute timers");

  // ---- parser ----
  const isArg = (p) => p[0] === "<";
  const tokenize = (line) => {
    const t = line.trim().split(/\s+/).filter(Boolean), out = [];
    for (let i = 0; i < t.length; i++) {
      // "g 0/1" -> "g0/1"; "interface vlan 10" -> "vlan10"
      const prev = (out[out.length - 1] || "").toLowerCase(), next = t[i + 1];
      const afterIf = prev.length > 2 && ("interface".startsWith(prev) || "passive-interface".startsWith(prev));
      if (next && /^[a-z]+$/i.test(t[i]) && (/^\d+\/[\d/.]+$/.test(next) || (afterIf && /^\d+$/.test(next))) && ifName(t[i] + next)) { out.push(t[i] + next); i++; }
      else out.push(t[i]);
    }
    return out;
  };
  const candidates = (mode, kind) => CMDS.filter((c) => c.mode === mode && (!c.kinds || c.kinds.includes(kind))).map((c) => ({ c, args: [] }));
  /** Keep the candidates whose word at position i fits tok. */
  const step = (alive, i, tok, rest) => {
    const at = alive.filter((a) => a.c.pat.length > i), low = tok.toLowerCase();
    const kw = at.filter((a) => !isArg(a.c.pat[i]) && a.c.pat[i].startsWith(low));
    const words = [...new Set(kw.map((a) => a.c.pat[i]))];
    const word = words.includes(low) ? low : words.length === 1 ? words[0] : null;
    if (word) return { alive: kw.filter((a) => a.c.pat[i] === word) };
    if (words.length) return { error: "ambiguous" };
    const args = at.filter((a) => isArg(a.c.pat[i])).map((a) => {
      const v = ARGS[a.c.pat[i]](REST.includes(a.c.pat[i]) ? rest : tok);
      return v === null ? null : { c: a.c, args: [...a.args, v] };
    }).filter(Boolean);
    return args.length ? { alive: args } : { error: "invalid" };
  };
  const parse = (tokens, mode, kind, neg) => {
    let alive = candidates(mode, kind);
    for (let i = 0; i < tokens.length; i++) {
      const r = step(alive, i, tokens[i], tokens.slice(i).join(" "));
      if (r.error) return { error: r.error, at: i };
      alive = r.alive;
      const ns = alive.find((a) => a.c.noise && a.c.pat.length === i + 1);
      if (ns && alive.length === 1) return { error: "noise", at: i };
      if (REST.includes(alive[0].c.pat[i])) return { hit: alive[0] };
    }
    const hit = alive.find((a) => a.c.pat.length === tokens.length);
    if (hit) return { hit };
    // "no switchport access vlan", "no ip address": arguments may be left out when negating
    if (neg && alive[0].c.slot && typeof alive[0].c.slot === "string" && alive.every((a) => a.c.slot === alive[0].c.slot)) return { hit: alive[0] };
    return { error: "incomplete", at: tokens.length };
  };

  // ---- session ----
  function createSession({ kind, host, ifs, setup = [] }) {
    const c = {
      kind, mode: "exec", ctx: [], cfg: { "": { hostname: `hostname ${host}` } },
      go(mode, ctx = []) { c.mode = mode; c.ctx = ctx; },
      set(slot, line) { if (line === null) delete c.cfg[""][slot]; else c.cfg[""][slot] = line; },
      put(slot, line) { (c.ctx.length ? c.ctx : [""]).forEach((k) => { if (line === null) delete c.cfg[k][slot]; else c.cfg[k][slot] = line; }); },
      addVlan(id) { const k = `vlan ${id}`; if (c.cfg[k] || +id === 1) { c.cfg[k] = c.cfg[k] || {}; return false; } c.cfg[k] = { vlan: k }; return true; },
      isL2: (k) => kind !== "router" && /Ethernet/.test(k) && !c.cfg[k].l3,
      needIf(n) {
        const k = `interface ${n}`;
        if (c.cfg[k]) return "";
        const virtual = /^Loopback/.test(n) || (/^Vlan/.test(n) && kind !== "router") || (kind === "router" && n.includes(".") && c.cfg[`interface ${n.split(".")[0]}`]);
        if (!virtual) return `% Invalid interface: ${short(n)} doesn't exist on this device`;
        c.cfg[k] = /^Vlan/.test(n) ? { shutdown: "shutdown" } : {};
        return "";
      },
      showRun() {
        const out = ["Building configuration...", ""];
        const line = (l) => l.replace(/^enable secret .*/, "enable secret 5 $1$mERr$<hash of your secret>");
        Object.entries(c.cfg[""]).filter(([k]) => !k.startsWith("route:")).forEach(([, l]) => out.push(line(l)));
        Object.keys(c.cfg).filter(Boolean).sort((a, b) => a.localeCompare(b, "en", { numeric: true })).forEach((k) => {
          out.push("!", k);
          Object.entries(c.cfg[k]).forEach(([s, l]) => { if (s !== "vlan" && l !== "no shutdown") out.push(` ${l}`); });
        });
        out.push("!");
        Object.entries(c.cfg[""]).filter(([k]) => k.startsWith("route:")).forEach(([, l]) => out.push(l));
        return [...out, "end"].join("\n");
      },
    };
    ifs.forEach((i) => { c.cfg[`interface ${ifName(i)}`] = { shutdown: kind === "router" ? "shutdown" : "no shutdown" }; });

    const MODE = { exec: "#", config: "(config)#", vlan: "(config-vlan)#", router: "(config-router)#" };
    const prompt = () => c.cfg[""].hostname.split(" ")[1] + (c.mode === "if" ? (c.ctx.length > 1 ? "(config-if-range)#" : c.ctx[0].includes(".") ? "(config-subif)#" : "(config-if)#") : MODE[c.mode]);

    const run = (hit, neg) => {
      const d = hit.c;
      if (d.run) return d.run(c, hit.args, neg) || "";
      const slot = typeof d.slot === "function" ? d.slot(hit.args) : d.slot;
      let n = 0;
      c.put(slot, neg ? null : d.pat.map((p) => (isArg(p) ? hit.args[n++] : p)).join(" "));
      return (!neg && d.warn && d.warn(hit.args)) || "";
    };

    function exec(line) {
      let tokens = tokenize(line);
      if (!tokens.length || tokens[0][0] === "!") return "";
      let mode = c.mode;
      if (mode !== "exec" && tokens[0].toLowerCase() === "do") {
        const r = parse(tokens.slice(1), "exec", kind);
        if (!r.hit) return message(r, tokens.slice(1), line);
        return /^(configure|exit)$/.test(r.hit.c.pat[0]) ? "% Not needed: you're already in configuration mode" : run(r.hit);
      }
      const neg = mode !== "exec" && tokens[0].toLowerCase() === "no";
      if (neg) tokens = tokens.slice(1);
      if (!tokens.length) return "% Incomplete command.";
      let r = parse(tokens, mode, kind, neg);
      // Global commands also work from a sub-mode, as on real IOS.
      if (!r.hit && mode !== "exec" && mode !== "config") {
        const g = parse(tokens, "config", kind, neg);
        if (g.hit) { c.go("config"); r = g; }
        else if (r.error === "invalid" && g.at > r.at) r = g;
      }
      return r.hit ? run(r.hit, neg) : message(r, tokens, line);
    }
    function message(r, tokens, line) {
      if (r.error === "ambiguous") return `% Ambiguous command:  "${line.trim()}"`;
      if (r.error === "incomplete") return "% Incomplete command.";
      if (r.error === "noise") return "(A real command, but this drill doesn't simulate it. You don't need it here.)";
      const hint = c.mode === "exec" && parse(tokens, "config", kind).hit ? "\n(Hint: that's a configuration command. Enter configuration mode first.)" : "";
      return `% Invalid input detected at "${tokens[r.at]}".${hint}`;
    }

    /** Words that can follow what's typed so far; the last token is a prefix unless the line ends in a space. */
    function next(line) {
      let tokens = tokenize(line), mode = c.mode;
      const open = !line || /\s$/.test(line);
      const part = open ? "" : (tokens.pop() || "").toLowerCase();
      if (mode !== "exec" && /^(no|do)$/i.test(tokens[0] || "")) { if (tokens[0].toLowerCase() === "do") mode = "exec"; tokens = tokens.slice(1); }
      const from = (m) => {
        let alive = candidates(m, kind);
        for (let i = 0; i < tokens.length; i++) { const r = step(alive, i, tokens[i], tokens[i]); if (r.error) return []; alive = r.alive; }
        const i = tokens.length;
        const w = alive.filter((a) => a.c.pat.length > i).map((a) => a.c.pat[i]).filter((p) => (isArg(p) ? open : p.startsWith(part)));
        if (open && i && alive.some((a) => a.c.pat.length === i)) w.push("<cr>");
        return w;
      };
      let words = from(mode);
      if (!words.length && mode !== "exec" && mode !== "config") words = from("config");
      return { part, words: [...new Set(words)].sort() };
    }
    const help = (line) => { const { words } = next(line); return words.length ? words.map((w) => `  ${w}`).join("\n") : "% Unrecognized command"; };
    const complete = (line) => {
      const { part, words } = next(line);
      return part && words.length === 1 ? line.slice(0, line.length - part.length) + words[0] + " " : line;
    };

    const bad = setup.map((l) => [l, exec(l)]).find(([, out]) => /^%|rejected|^Bad|^\(/.test(out));
    if (bad) throw new Error(`setup failed: ${bad.join(" → ")}`);
    c.go("exec");
    return { prompt, exec, help, complete, config: () => c.cfg, end: () => c.go("exec") };
  }

  // ---- grading ----
  /** Replace OSPF network / passive-interface commands by their effect on each interface. */
  const normalize = (cfg) => {
    const out = JSON.parse(JSON.stringify(cfg));
    const procs = Object.keys(cfg).filter((k) => k.startsWith("router ospf"));
    Object.keys(out).filter((k) => k.startsWith("interface ")).forEach((k) => {
      const s = out[k], name = k.slice(10);
      let on = s.ospf ? s.ospf.match(/ospf (\d+) area (\d+)/).slice(1) : null;
      delete s.ospf;
      const addr = s.ip && ipInt(s.ip.split(" ")[2]);
      if (!on && addr) procs.forEach((p) => {
        // the most specific matching network statement decides the area
        const m = Object.values(cfg[p]).map((l) => l.match(/^network (\S+) (\S+) area (\d+)/)).filter((x) => x && ((addr ^ ipInt(x[1])) & ~ipInt(x[2])) === 0).sort((a, b) => ipInt(a[2]) - ipInt(b[2]))[0];
        if (m && !on) on = [p.split(" ")[2], m[3]];
      });
      if (!on) return;
      s.ospfOn = `OSPF ${on[0]} enabled in area ${on[1]}`;
      const p = cfg[`router ospf ${on[0]}`] || {};
      if (p["pass:default"] ? !p[`act:${name}`] : p[`pass:${name}`]) s.ospfPassive = `passive in OSPF ${on[0]}`;
    });
    procs.forEach((p) => Object.keys(out[p]).filter((k) => /^(net|pass|act):/.test(k)).forEach((k) => delete out[p][k]));
    return out;
  };
  const HARMLESS = ["desc", "vlan", "name", "nonego", "svcenc"]; // fine to add even when not asked for
  function grade(task, session) {
    const ref = createSession(task);
    task.solution.forEach((l) => ref.exec(l));
    const want = normalize(ref.config()), got = normalize(session.config()), out = [];
    [...new Set([...Object.keys(want), ...Object.keys(got)])].forEach((k) => {
      const w = want[k] || {}, g = got[k] || {}, where = k ? `${short(k)}: ` : "";
      [...new Set([...Object.keys(w), ...Object.keys(g)])].forEach((s) => {
        if (w[s] === g[s] || (!w[s] && HARMLESS.includes(s))) return;
        out.push(!g[s] ? `${where}missing “${w[s]}”` : !w[s] ? `${where}“${g[s]}” wasn't asked for` : `${where}you have “${g[s]}”, it should be “${w[s]}”`);
      });
    });
    return out;
  }

  // ---- task generators ----
  const lan = () => pick([`192.168.${rnd(1, 250)}`, `10.${rnd(1, 250)}.${rnd(0, 250)}`, `172.${rnd(16, 31)}.${rnd(0, 250)}`]);
  const some = (arr, n) => CCNA.shuffle(arr).slice(0, n);
  const RIFS = ["g0/0", "g0/1", "g0/2"], SIFS = ["g0/1", "g0/2", "g0/3", "g0/4", "g0/5", "g0/6", "g0/7", "g0/8"];
  const G = (i) => i.toUpperCase();
  const router = (o) => ({ kind: "router", host: "R1", ifs: RIFS, ...o });
  const swtch = (o) => ({ kind: "l2", host: "SW1", ifs: SIFS, ...o });
  const VLANS = [["ENGINEERING", 10], ["SALES", 20], ["HR", 30], ["GUEST", 40], ["SERVERS", 50], ["FINANCE", 60]];

  const basic = [
    () => {
      const name = `${pick(["BR", "HQ", "EDGE", "CORE"])}-${pick(["R", "SW"])}${rnd(1, 9)}`, pw = pick(["Cisc0123", "S3cure!", "N3tw0rk", "ccnaPass1"]);
      return { kind: name.includes("-R") ? "router" : "l2", host: name.includes("-R") ? "Router" : "Switch", ifs: RIFS,
        goals: [`Set the hostname to <code>${name}</code>`, `Protect privileged EXEC mode with the password <code>${pw}</code>, stored as a <b>hash</b>`, "Encrypt the other plaintext passwords in the config"],
        solution: ["configure terminal", `hostname ${name}`, `enable secret ${pw}`, "service password-encryption"],
        notes: "<code>enable secret</code> is stored as a hash and always wins over <code>enable password</code>. <code>service password-encryption</code> only applies weak type 7 encryption, and doesn't touch the secret." };
    },
    () => {
      const len = rnd(24, 30), net = lan(), i = pick(RIFS), block = 2 ** (32 - len), base = block * rnd(0, 256 / block - 1), last = Math.random() < 0.5;
      const a = `${net}.${last ? base + block - 2 : base + 1}`, d = pick(["LAN", "to-SW1", "Users", "Branch office"]);
      return router({ goals: [`Give ${G(i)} the <b>${last ? "last" : "first"} usable</b> address of <code>${net}.${base}/${len}</code>`, `Set its description to <code>${d}</code>`, "Make sure the interface is enabled"],
        solution: ["configure terminal", `interface ${i}`, `description ${d}`, `ip address ${a} ${mask(len)}`, "no shutdown"],
        notes: `/${len} = ${mask(len)}. Router interfaces are <b>shut down by default</b>, so <code>no shutdown</code> is needed.` });
    },
    () => {
      const i = pick(SIFS.slice(0, 4)), s = pick(["10", "100"]), d = pick(["full", "half"]);
      return swtch({ goals: [`Hard-set ${G(i)} to <b>${s} Mbps, ${d} duplex</b>`, "Administratively disable the unused ports <b>G0/5 to G0/8</b>"],
        solution: ["configure terminal", `interface ${i}`, `speed ${s}`, `duplex ${d}`, "interface range g0/5 - 8", "shutdown"],
        notes: "If the other end still autonegotiates, it senses the speed but falls back to <b>half duplex</b> at 10/100 Mbps. That's how duplex mismatches happen." });
    },
  ];

  const route = () => {
    const a = some(["10.0.12.2", "10.0.13.3"], 2), len = pick([24, 24, 25, 26, 27, 28, 22, 20]);
    const third = len < 24 ? 2 ** (24 - len) * rnd(0, 2 ** (len - 16) - 1) : rnd(0, 250), fourth = len > 24 ? 2 ** (32 - len) * rnd(0, 2 ** (len - 24) - 1) : 0;
    return { nh: a, len, net: `172.${rnd(16, 31)}.${third}.${fourth}` };
  };
  const links = ["conf t", "int g0/0", "ip address 10.0.12.1 255.255.255.0", "no shut", "int g0/1", "ip address 10.0.13.1 255.255.255.0", "no shut", "int g0/2", "ip address 203.0.113.2 255.255.255.252", "no shut"];
  const LINKS = "<b>G0/0</b> 10.0.12.1/24 · <b>G0/1</b> 10.0.13.1/24 · <b>G0/2</b> 203.0.113.2/30 (ISP)";
  const R = (o) => router({ setup: links, context: LINKS, ...o });
  const routes = [
    () => { const r = route(); return R({ goals: [`Add a static route to <code>${r.net}/${r.len}</code> via next hop <code>${r.nh[0]}</code>`], solution: ["configure terminal", `ip route ${r.net} ${mask(r.len)} ${r.nh[0]}`], notes: `/${r.len} = ${mask(r.len)}. <code>ip route</code> takes a subnet mask, not a wildcard.` }); },
    () => R({ goals: ["Send all traffic without a more specific route to the ISP router, <code>203.0.113.1</code>"], solution: ["configure terminal", "ip route 0.0.0.0 0.0.0.0 203.0.113.1"], notes: "0.0.0.0/0 matches everything, but it's the least specific route, so it's only used when nothing else matches." }),
    () => { const r = route(), ad = pick([115, 120, 130, 150, 200]); return R({
      goals: [`R1 learns <code>${r.net}/${r.len}</code> through OSPF. Add a <b>floating static</b> backup route via <code>${r.nh[0]}</code> with an administrative distance of <b>${ad}</b>`],
      solution: ["configure terminal", `ip route ${r.net} ${mask(r.len)} ${r.nh[0]} ${ad}`], notes: `AD ${ad} is worse than OSPF's 110, so the static route stays out of the routing table until the OSPF route disappears.` }); },
    () => { const r = route(), ad = pick([5, 10, 50, 100]); return R({
      goals: [`Add a primary static route to <code>${r.net}/${r.len}</code> via <code>${r.nh[0]}</code>`, `Add a backup route to the same network via <code>${r.nh[1]}</code> with an AD of <b>${ad}</b>`],
      solution: ["configure terminal", `ip route ${r.net} ${mask(r.len)} ${r.nh[0]}`, `ip route ${r.net} ${mask(r.len)} ${r.nh[1]} ${ad}`], notes: "Static routes default to AD 1. A higher AD makes a route <b>floating</b>: it's only installed when the primary is gone." }); },
    () => { const h = `172.${rnd(16, 31)}.${rnd(0, 250)}.${rnd(1, 254)}`, nh = pick(["10.0.12.2", "10.0.13.3"]); return R({
      goals: [`Add a <b>host route</b> to the server <code>${h}</code> via <code>${nh}</code>`], solution: ["configure terminal", `ip route ${h} 255.255.255.255 ${nh}`], notes: "A host route is a /32: every bit has to match." }); },
    () => { const r = route(); return R({
      goals: [`Add a <b>fully specified</b> static route to <code>${r.net}/${r.len}</code>: exit interface G0/0 and next hop <code>10.0.12.2</code>`], solution: ["configure terminal", `ip route ${r.net} ${mask(r.len)} g0/0 10.0.12.2`],
      notes: "Fully specified = exit interface <b>and</b> next hop. With only an Ethernet exit interface, the router has to rely on proxy ARP." }); },
  ];

  const vlans = [
    () => { const [n, v] = pick(VLANS), a = rnd(1, 3), b = a + rnd(1, 3); return swtch({
      goals: [`Create VLAN <b>${v}</b> named <code>${n}</code>`, `Make G0/${a} to G0/${b} <b>access ports</b> in VLAN ${v}`],
      solution: ["configure terminal", `vlan ${v}`, `name ${n}`, `interface range g0/${a} - ${b}`, "switchport mode access", `switchport access vlan ${v}`],
      notes: "<code>switchport access vlan</code> alone leaves the port in dynamic mode, so set the mode explicitly." }); },
    () => { const l3 = Math.random() < 0.5, i = pick(SIFS), vs = some(VLANS, 3).map((x) => x[1]).sort((a, b) => a - b), nat = pick([99, 999, 1001]), quiet = Math.random() < 0.5; return swtch({
      kind: l3 ? "l3" : "l2", context: l3 ? "SW1 supports both ISL and 802.1Q." : "SW1 supports 802.1Q only.",
      goals: [`Make ${G(i)} a <b>802.1Q trunk</b>`, `Native VLAN <b>${nat}</b>`, `Allow only VLANs <b>${vs.join(", ")}</b>`, ...(quiet ? ["Stop the port from sending DTP frames"] : [])],
      solution: ["configure terminal", `interface ${i}`, ...(l3 ? ["switchport trunk encapsulation dot1q"] : []), "switchport mode trunk", `switchport trunk native vlan ${nat}`, `switchport trunk allowed vlan ${vs.join(",")}`, ...(quiet ? ["switchport nonegotiate"] : [])],
      notes: l3 ? "A switch that also supports ISL needs <code>switchport trunk encapsulation dot1q</code> <b>before</b> <code>switchport mode trunk</code>." : "An 802.1Q-only switch has no <code>switchport trunk encapsulation</code> command." }); },
    () => { const i = pick(SIFS), [a, b, n] = some(VLANS, 3).map((x) => x[1]), rm = Math.random() < 0.3; return swtch({
      setup: ["conf t", `int ${i}`, "switchport mode trunk", `switchport trunk allowed vlan ${a},${b}${rm ? `,${n}` : ""}`],
      context: `${G(i)} is already a trunk that allows VLANs ${[a, b, ...(rm ? [n] : [])].sort((x, y) => x - y).join(", ")}.`,
      goals: [rm ? `Stop allowing VLAN <b>${n}</b> on the trunk, and keep the others` : `Also allow VLAN <b>${n}</b> on the trunk, and keep the existing VLANs`],
      solution: ["configure terminal", `interface ${i}`, `switchport trunk allowed vlan ${rm ? "remove" : "add"} ${n}`],
      notes: "Without <code>add</code> or <code>remove</code>, the command <b>replaces</b> the whole list and cuts off the other VLANs. A classic outage, and a classic exam trap." }); },
    () => { const vs = some(VLANS, 2).map((x) => x[1]).sort((a, b) => a - b), p = `192.168`, i = pick(RIFS), nat = Math.random() < 0.35; return router({
      context: `${G(i)} connects to a trunk port on SW1.`,
      goals: ["Configure <b>router on a stick</b>, with the VLAN ID as the subinterface number:", ...vs.map((v, k) => `VLAN ${v}${nat && k === 0 ? " (the <b>native VLAN</b>)" : ""}: gateway <code>${p}.${v}.1/24</code>`), `Make sure ${G(i)} is up`],
      solution: ["configure terminal", `interface ${i}`, "no shutdown", ...vs.flatMap((v, k) => [`interface ${i}.${v}`, `encapsulation dot1q ${v}${nat && k === 0 ? " native" : ""}`, `ip address ${p}.${v}.1 255.255.255.0`])],
      notes: "Set the encapsulation before the IP address. The physical interface needs no IP address, only <code>no shutdown</code>." }); },
    () => { const vs = some(VLANS, 2).map((x) => x[1]).sort((a, b) => a - b); return swtch({
      kind: "l3", host: "MLS1", setup: ["conf t", ...vs.map((v) => `vlan ${v}`)], context: `VLANs ${vs.join(" and ")} already exist.`,
      goals: ["Turn on IPv4 routing on this multilayer switch", ...vs.map((v) => `Create an SVI for VLAN ${v} with <code>10.0.${v}.1/24</code>, enabled`)],
      solution: ["configure terminal", "ip routing", ...vs.flatMap((v) => [`interface vlan ${v}`, `ip address 10.0.${v}.1 255.255.255.0`, "no shutdown"])],
      notes: "Without <code>ip routing</code>, the switch won't route between its SVIs. In this drill SVIs start shut down, so enable each one." }); },
    () => { const i = pick(SIFS), n = rnd(1, 250); return swtch({
      kind: "l3", host: "MLS1", context: `${G(i)} connects to R1.`,
      goals: [`Turn ${G(i)} into a <b>routed port</b> with <code>10.${n}.0.2/30</code>`, "Turn on IPv4 routing"],
      solution: ["configure terminal", "ip routing", `interface ${i}`, "no switchport", `ip address 10.${n}.0.2 255.255.255.252`], notes: "<code>no switchport</code> comes first: a Layer 2 port can't take an IP address." }); },
  ];

  const ospf = [
    () => { const pid = pick([1, 1, 10, 100]), n = rnd(1, 9), rid = `${n}.${n}.${n}.${n}`; return R({
      goals: [`Run OSPF process <b>${pid}</b> in <b>area 0</b> on G0/0 and G0/1, but <b>not</b> on G0/2`, `Set the router ID to <code>${rid}</code>`],
      solution: ["configure terminal", `router ospf ${pid}`, `router-id ${rid}`, `network 10.0.12.0 ${wild(24)} area 0`, `network 10.0.13.0 ${wild(24)} area 0`],
      notes: "The <code>network</code> command selects <b>interfaces</b> by address, using a wildcard mask. <code>ip ospf &lt;pid&gt; area 0</code> on each interface works too." }); },
    () => { const p = pick([["g0/0", "g0/1"], ["g0/1", "g0/0"]]); return R({
      setup: [...links, "router ospf 1", "network 10.0.12.0 0.0.0.255 area 0", "network 10.0.13.0 0.0.0.255 area 0"], context: `${LINKS}<br>OSPF 1 already runs on G0/0 and G0/1.`,
      goals: [`${G(p[0])} only has PCs. Stop sending OSPF hellos there, but keep advertising its network`, `Keep the OSPF neighbor on ${G(p[1])}`],
      solution: ["configure terminal", "router ospf 1", `passive-interface ${p[0]}`],
      notes: "<code>passive-interface default</code> followed by <code>no passive-interface</code> on the neighbor link works too." }); },
    () => R({
      setup: [...links, "router ospf 1", "network 10.0.12.0 0.0.0.255 area 0"], context: `${LINKS}<br>OSPF 1 already runs on G0/0.`,
      goals: ["Add a default route to the ISP, <code>203.0.113.1</code>", "Advertise it to the other OSPF routers (only while R1 has it)"],
      solution: ["configure terminal", "ip route 0.0.0.0 0.0.0.0 203.0.113.1", "router ospf 1", "default-information originate"],
      notes: "Without <code>always</code>, the default route is only advertised while R1 has one itself. R1 becomes an <b>ASBR</b>." }),
    () => { const gig = pick([10, 100]), pr = pick([0, 50, 100, 255]), cost = rnd(5, 90); return R({
      setup: [...links, "router ospf 1", "network 10.0.0.0 0.0.255.255 area 0"], context: `${LINKS}<br>OSPF 1 already runs on G0/0 and G0/1.`,
      goals: [`Set the reference bandwidth so that a <b>${gig} Gbps</b> link has a cost of 1`, `Set the OSPF cost of G0/0 to <b>${cost}</b>`, pr === 0 ? "Make sure R1 can <b>never</b> become DR or BDR on G0/1" : `Set R1's OSPF priority on G0/1 to <b>${pr}</b>`],
      solution: ["configure terminal", "router ospf 1", `auto-cost reference-bandwidth ${gig * 1000}`, "interface g0/0", `ip ospf cost ${cost}`, "interface g0/1", `ip ospf priority ${pr}`],
      notes: "Reference bandwidth is in <b>Mbps</b>, and should match on all routers. Priority 0 means a router can't become DR or BDR; the default is 1." }); },
  ];

  // ---- registration ----
  const make = (name, blurb, tasks) => {
    let last = -1;
    return { name, blurb, typing: true, tasks, gen() {
      let k; do k = rnd(0, tasks.length - 1); while (k === last && tasks.length > 1);
      last = k;
      const task = tasks[k](), session = createSession(task);
      return {
        prompt: `${task.context ? `<p class="muted">${task.context}</p>` : ""}<ul class="goals">${task.goals.map((g) => `<li>${g}</li>`).join("")}</ul>`,
        session, grade: () => grade(task, session),
        explain: `<p>${task.notes}</p><pre class="code exhibit">${CCNA.esc(task.solution.join("\n"))}</pre>`,
      };
    } };
  };
  const D = CCNA.DRILLS;
  D.cfgbasic = make("Config: device & interfaces", "Type it: hostname, enable secret, IP addresses, speed and duplex.", basic);
  D.cfgroute = make("Config: static routes", "Type it: network, default, host and floating static routes.", routes);
  D.cfgvlan = make("Config: VLANs & trunks", "Type it: access ports, trunks, router on a stick, SVIs, routed ports.", vlans);
  D.cfgospf = make("Config: OSPF", "Type it: networks, router ID, passive interfaces, default route, cost.", ospf);
  CCNA.configDrill = { createSession, grade };
})();
