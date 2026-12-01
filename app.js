const industryColors = {
  "人工智能": "#2f80ed",
  "工业母机": "#7557c8",
  "真空装备": "#079b9b",
  "电子信息": "#e8892b"
};
const industries = ["人工智能", "工业母机", "真空装备", "电子信息"];
const state = { chain: "全部", item: null, search: "", company: null };
let data;
let map;
let markerLayer;
let relationChart;

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>'"]/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;","'":"&#39;",'"':"&quot;"}[c]));
const primaryIndustry = (c) => c.roles?.[0]?.industry || "人工智能";

function companyMatches(c) {
  const chainOk = state.chain === "全部" || c.roles.some(r => r.industry === state.chain);
  const itemOk = !state.item || c.roles.some(r => r.industry === state.item.industry && r.item === state.item.item);
  const q = state.search.trim().toLowerCase();
  const searchOk = !q || [c.short, c.full, c.address, ...(c.products || []), ...c.roles.map(r => r.item)].join(" ").toLowerCase().includes(q);
  return chainOk && itemOk && searchOk;
}

function initNav() {
  const nav = $("chainNav");
  const names = ["全部", ...industries];
  nav.innerHTML = names.map(n => `<button type="button" data-chain="${esc(n)}" class="${n === state.chain ? "active" : ""}">${esc(n)}</button>`).join("");
  nav.querySelectorAll("button").forEach(btn => btn.addEventListener("click", () => {
    state.chain = btn.dataset.chain;
    state.item = null;
    state.company = null;
    initNav();
    renderAll();
  }));
}

function renderStats() {
  const visible = data.companies.filter(companyMatches);
  const itemCount = data.chains.reduce((n, ch) => n + ch.streams.reduce((a, st) => a + st.sections.reduce((b, sec) => b + sec.items.length, 0), 0), 0);
  const exactCount = visible.filter(c => c.precision !== "城市级位置").length;
  $("statsGrid").innerHTML = `
    <div class="stat"><strong>${visible.length}</strong><span>当前企业</span></div>
    <div class="stat"><strong>${itemCount}</strong><span>关键环节</span></div>
    <div class="stat"><strong>${exactCount}</strong><span>精确落点</span></div>`;
}

function renderTree() {
  const tree = $("chainTree");
  const chains = data.chains.filter(ch => state.chain === "全部" || ch.name === state.chain);
  tree.innerHTML = chains.map((ch, idx) => {
    const chainItems = ch.streams.flatMap(st => st.sections.flatMap(sec => sec.items.map(it => ({ stream: st.stream, section: sec.section, ...it }))));
    const open = state.chain !== "全部" || idx === 0;
    return `<details class="chain-group" ${open ? "open" : ""}>
      <summary><span style="color:${industryColors[ch.name]}">${esc(ch.name)}</span><span class="chain-count">${chainItems.length}个环节</span></summary>
      ${ch.streams.map(st => `<div class="stream-block">
        <div class="stream-name">${esc(st.stream)}</div>
        ${st.sections.map(sec => `<div>
          <div class="section-name">${esc(sec.section)}</div>
          ${sec.items.map(it => {
            const active = state.item && state.item.industry === ch.name && state.item.item === it.item;
            return `<button type="button" class="item-button ${active ? "active" : ""}" data-industry="${esc(ch.name)}" data-item="${esc(it.item)}">${esc(it.item)}<span class="item-count">${it.companies.length}户</span></button>`;
          }).join("")}
        </div>`).join("")}
      </div>`).join("")}
    </details>`;
  }).join("");
  tree.querySelectorAll(".item-button").forEach(btn => btn.addEventListener("click", () => {
    state.item = { industry: btn.dataset.industry, item: btn.dataset.item };
    state.company = null;
    renderAll();
    renderItemDetail(state.item);
  }));
}

function initMap() {
  map = L.map("map", { zoomControl: true, preferCanvas: true }).setView([34.5, 108.5], 4);
  L.tileLayer("https://webrd0{s}.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=8&x={x}&y={y}&z={z}", {
    maxZoom: 18,
    subdomains: ["1", "2", "3", "4"],
    attribution: "&copy; 高德地图 AutoNavi"
  }).addTo(map);
  markerLayer = L.markerClusterGroup ? L.markerClusterGroup({ chunkedLoading: true, maxClusterRadius: 48 }) : L.layerGroup();
  markerLayer.addTo(map);
}

function renderMarkers() {
  markerLayer.clearLayers();
  const visible = data.companies.filter(companyMatches).filter(c => Number.isFinite(c.lat) && Number.isFinite(c.lng));
  const bounds = [];
  visible.forEach(c => {
    const ind = primaryIndustry(c);
    const color = c.precision === "城市级位置" ? "#c89b3c" : industryColors[ind];
    const marker = L.circleMarker([c.lat, c.lng], {
      radius: state.company === c.short ? 9 : 6,
      color: "#ffffff", weight: 1.5, fillColor: color, fillOpacity: .92
    });
    marker.bindPopup(`<div class="popup-title">${esc(c.short)}</div><div class="popup-meta">${esc(c.full)}<br>${esc(c.roles.map(r => r.item).slice(0, 3).join("、"))}</div>`);
    marker.on("click", () => selectCompany(c.short));
    markerLayer.addLayer(marker);
    bounds.push([c.lat, c.lng]);
  });
  if (bounds.length) {
    map.fitBounds(bounds, { padding: [35, 35], maxZoom: bounds.length === 1 ? 10 : 6 });
  }
}

function infoRow(label, value) {
  if (!value || (Array.isArray(value) && !value.length)) return "";
  const text = Array.isArray(value) ? value.join("、") : value;
  return `<div class="info-row"><b>${esc(label)}</b><span>${esc(text)}</span></div>`;
}

function badgeList(items, gold=false) {
  if (!items || !items.length) return `<div class="subtle">暂未收录已核验信息</div>`;
  return `<div class="badge-row">${items.map(x => `<span class="badge ${gold ? "gold" : ""}">${esc(x)}</span>`).join("")}</div>`;
}

function selectCompany(short) {
  state.company = short;
  renderMarkers();
  const c = data.companies.find(x => x.short === short);
  if (!c) return;
  const roles = c.roles.map(r => `${r.industry}产业链${r.stream}“${r.item}”`);
  $("detailPanel").innerHTML = `
    <div class="eyebrow">企业详情</div>
    <h2>${esc(c.full)}</h2>
    <div class="subtle">${esc(c.short)} · ${esc(c.precision || "注册地址位置")}</div>
    <div class="badge-row">${roles.map(x => `<span class="badge">${esc(x)}</span>`).join("")}</div>
    <div class="info-list">
      ${infoRow("成立时间", c.start_date)}
      ${infoRow("注册资本", c.reg_capi)}
      ${infoRow("上市状态", c.listedsector ? `${c.listedsector}${c.listed}` : c.listed)}
      ${infoRow("注册地址", c.address)}
      ${infoRow("所属行业", [c.industry_2, c.industry_3].filter(Boolean).join(" / "))}
      ${infoRow("主营产品", c.products)}
    </div>
    <h3>国家级称号</h3>${badgeList(c.honors)}
    <h3>权威行业榜单</h3>${badgeList(c.rankings, true)}
    <h3>核验来源</h3><div class="subtle">Moss企业画像、公开权威榜单及企业公开资料；无来源荣誉未写入。</div>`;
  if (Number.isFinite(c.lat) && Number.isFinite(c.lng)) map.setView([c.lat, c.lng], Math.max(map.getZoom(), 8));
}

function renderItemDetail(sel) {
  const chain = data.chains.find(ch => ch.name === sel.industry);
  const itemObj = chain?.streams.flatMap(st => st.sections.flatMap(sec => sec.items)).find(x => x.item === sel.item);
  if (!itemObj) return;
  const companies = itemObj.companies.map(s => data.companies.find(c => c.short === s)).filter(Boolean);
  $("detailPanel").innerHTML = `
    <div class="eyebrow">关键环节</div>
    <h2>${esc(sel.item)}</h2>
    <div class="subtle">${esc(sel.industry)}产业链 · ${itemObj.companies.length}户重点企业</div>
    <h3>对应企业</h3>
    ${companies.map(c => `<button type="button" class="company-link" data-short="${esc(c.short)}"><b>${esc(c.short)}</b><br><span class="subtle">${esc(c.full)}</span></button>`).join("")}
    <h3>环节说明</h3>
    <div class="subtle">点击企业可在地图中定位，并查看工商信息、主营产品、国家级称号和权威行业榜单。</div>`;
  $("detailPanel").querySelectorAll(".company-link").forEach(btn => btn.addEventListener("click", () => selectCompany(btn.dataset.short)));
}

function renderDefaultDetail() {
  const visible = data.companies.filter(companyMatches);
  $("detailPanel").innerHTML = `<div class="detail-empty">
    <strong>选择产业链环节或地图企业</strong>
    <div>左侧按上游、中游、下游逐级展开；点击企业标记后，这里会显示企业位置、主营产品、国家级称号、权威榜单和产业链角色。</div>
    <div class="badge-row" style="margin-top:18px"><span class="badge">当前 ${visible.length} 家企业</span><span class="badge gold">关系视图可展示跨产业支撑关系</span></div>
  </div>`;
}

function endpointFor(rel, end) {
  const name = end === "from" ? rel.from : rel.to;
  if (rel.from === "电子信息" && rel.to === "人工智能") return end === "from" ? "电子信息中游" : "人工智能上游";
  if (rel.from === "工业母机" && rel.to === "真空装备") return end === "from" ? "工业母机中游" : "真空装备上游";
  if (rel.from === "工业母机" && rel.to === "电子信息") return end === "from" ? "工业母机中游" : "电子信息上游";
  if (rel.from === "真空装备" && rel.to === "电子信息") return end === "from" ? "真空装备中游" : "电子信息中游";
  if (rel.from === "电子信息" && rel.to === "工业母机") return end === "from" ? "电子信息中游" : "工业母机上游";
  if (rel.from === "电子信息" && rel.to === "真空装备") return end === "from" ? "电子信息中游" : "真空装备中游";
  if (rel.from === "人工智能") return end === "from" ? "人工智能中游" : `${name}${end === "to" ? "中游" : ""}`;
  return `${name}${end === "from" ? "上游" : "下游"}`;
}

function renderRelationChart() {
  const el = $("relationChart");
  if (!relationChart) relationChart = echarts.init(el);
  const nodes = [];
  const chartW = Math.max(el.clientWidth || 1200, 900);
  const nodeIndex = new Map();
  industries.forEach((ind, yi) => {
    ["上游", "中游", "下游"].forEach((st, xi) => {
      const id = ind + st;
      nodeIndex.set(id, nodes.length);
      nodes.push({
        id, name: id, x: chartW * (0.16 + xi * 0.34), y: 62 + yi * 78,
        category: industries.indexOf(ind), symbolSize: st === "中游" ? 54 : 48,
        label: { color: "#fff", fontWeight: 700, formatter: `${ind}\n${st}` }
      });
    });
  });
  const edges = [];
  industries.forEach(ind => {
    edges.push({ source: ind + "上游", target: ind + "中游", lineStyle: { color: "rgba(255,255,255,.34)", width: 2, curveness: 0 }, labelText: "链内传导" });
    edges.push({ source: ind + "中游", target: ind + "下游", lineStyle: { color: "rgba(255,255,255,.34)", width: 2, curveness: 0 }, labelText: "链内传导" });
  });
  data.relations.forEach(rel => {
    edges.push({
      source: endpointFor(rel, "from"), target: endpointFor(rel, "to"),
      lineStyle: { color: rel.type === "赋能" ? "#e9bd62" : "#61c6ff", width: 2.5, curveness: .18, type: rel.type === "赋能" ? "dashed" : "solid" },
      labelText: rel.label
    });
  });
  relationChart.setOption({
    backgroundColor: "transparent",
    tooltip: {
      trigger: "item",
      formatter: p => p.dataType === "edge" ? esc(p.data.labelText || "链内传导") : esc(p.name)
    },
    series: [{
      type: "graph", layout: "none", roam: false, edgeSymbol: ["none", "arrow"], edgeSymbolSize: 8,
      categories: industries.map((name, i) => ({ name, itemStyle: { color: industryColors[name] } })),
      data: nodes, links: edges,
      emphasis: { focus: "adjacency" },
      label: { show: true, fontSize: 12 },
      lineStyle: { opacity: .9 }
    }]
  }, true);
  relationChart.resize();
}

function renderAll() {
  renderStats();
  renderTree();
  renderMarkers();
  if (!state.company && !state.item) renderDefaultDetail();
  if (relationChart) renderRelationChart();
}

function bindEvents() {
  $("searchInput").addEventListener("input", e => {
    state.search = e.target.value;
    state.company = null;
    renderStats(); renderMarkers(); renderDefaultDetail();
  });
  $("clearFilter").addEventListener("click", () => {
    state.chain = "全部"; state.item = null; state.search = ""; state.company = null;
    $("searchInput").value = "";
    initNav(); renderAll();
  });
  $("toggleRelations").addEventListener("click", () => {
    $("relationDrawer").classList.add("open");
    setTimeout(renderRelationChart, 40);
  });
  $("closeRelations").addEventListener("click", () => $("relationDrawer").classList.remove("open"));
  window.addEventListener("resize", () => relationChart && relationChart.resize());
}

fetch("data.json")
  .then(r => r.json())
  .then(json => {
    data = json;
    initNav(); initMap(); bindEvents(); renderAll();
  })
  .catch(err => {
    $("detailPanel").innerHTML = `<div class="detail-empty"><strong>数据加载失败</strong><div>${esc(err.message)}</div></div>`;
  });
