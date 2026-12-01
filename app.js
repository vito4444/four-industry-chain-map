const industryColors = {
  "人工智能": "#2f80ed",
  "工业母机": "#7557c8",
  "真空装备": "#079b9b",
  "电子信息": "#e8892b"
};
const industries = ["人工智能", "工业母机", "真空装备", "电子信息"];
const state = { chain: "全部", item: null, search: "", company: null };
const urlParams = new URLSearchParams(window.location.search);
if (industries.includes(urlParams.get("chain"))) state.chain = urlParams.get("chain");
let data;
let map;
let markerLayer;
let plainMarkerLayer;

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
    renderAll(true);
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
    renderAll(true);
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
  markerLayer = L.markerClusterGroup ? L.markerClusterGroup({ chunkedLoading: true, maxClusterRadius: 42 }) : L.layerGroup();
  plainMarkerLayer = L.layerGroup();
  markerLayer.addTo(map);
  plainMarkerLayer.addTo(map);
  map.on("zoomend", () => renderMarkers(false));
}

function shouldShowLabels() {
  return Boolean(state.item || state.search || state.chain !== "全部" || map.getZoom() >= 6);
}

function renderMarkers(fitBounds = true) {
  markerLayer.clearLayers();
  plainMarkerLayer.clearLayers();
  const visible = data.companies.filter(companyMatches).filter(c => Number.isFinite(c.lat) && Number.isFinite(c.lng));
  const bounds = [];
  const showLabels = shouldShowLabels();
  visible.forEach(c => {
    const ind = primaryIndustry(c);
    const color = c.precision === "城市级位置" ? "#c89b3c" : industryColors[ind];
    const html = `<span class="marker-dot" style="background:${color}"></span>${showLabels ? `<span class="marker-label">${esc(c.short)}</span>` : ""}`;
    const icon = L.divIcon({ className: "company-marker", html, iconSize: null, iconAnchor: [7, 8] });
    const marker = L.marker([c.lat, c.lng], { icon });
    marker.bindPopup(`<div class="popup-title">${esc(c.short)}</div><div class="popup-meta">${esc(c.full)}<br>${esc(c.roles.map(r => r.item).slice(0, 3).join("、"))}</div>`);
    marker.on("click", () => selectCompany(c.short));
    const useCluster = state.chain === "全部" && !state.item && !state.search;
    (useCluster ? markerLayer : plainMarkerLayer).addLayer(marker);
    bounds.push([c.lat, c.lng]);
  });
  if (fitBounds && bounds.length) {
    map.fitBounds(bounds, { padding: [35, 35], maxZoom: bounds.length === 1 ? 10 : 6 });
  }
}

function infoRow(label, value) {
  if (!value || (Array.isArray(value) && !value.length)) return "";
  const text = Array.isArray(value) ? value.join("、") : value;
  return `<div class="info-row"><b>${esc(label)}</b><span>${esc(text)}</span></div>`;
}

function badgeList(items, gold=false) {
  if (!items || !items.length) return `<div class="subtle">公开资料未收录或未核验</div>`;
  return `<div class="badge-row">${items.map(x => `<span class="badge ${gold ? "gold" : ""}">${esc(x)}</span>`).join("")}</div>`;
}

function inferApplications(c) {
  const txt = [...(c.products || []), ...c.roles.map(r => r.item), ...c.roles.map(r => r.section), c.scope || ""].join(" ");
  const pools = [
    [["数据","训练","语音","图像","自然语言","大模型"], "人工智能数据与模型服务"],
    [["半导体","集成电路","晶圆","芯片"], "半导体和电子信息制造"],
    [["机器人","具身智能","减速器","伺服","灵巧手","关节"], "机器人与智能装备"],
    [["机床","数控","刀具","丝杠","导轨","铸造","锻压","增材"], "工业母机和精密制造"],
    [["真空","镀膜","分子泵","真空炉","检漏"], "真空装备和薄膜制造"],
    [["光伏","锂电","电池","储能"], "新能源和能源电子"],
    [["汽车","车规","智能座舱","压铸"], "汽车及新能源汽车"],
    [["航空","航天","军工","雷达"], "航空航天和高端装备"],
    [["医疗","医药","生物"], "医疗健康和生命科学"],
    [["数据中心","云计算","服务器","算力","光模块"], "算力基础设施"],
    [["显示","面板","OLED","LED"], "新型显示"]
  ];
  const out = [];
  pools.forEach(([keys, name]) => {
    if (keys.some(k => txt.includes(k)) && !out.includes(name)) out.push(name);
  });
  if (!out.length && c.industry_2) out.push(c.industry_2);
  return out.slice(0, 4);
}

function insightSections(c) {
  const products = (c.products || []).slice(0, 8).join("、");
  const items = [...new Set(c.roles.map(r => r.item))].slice(0, 4).join("、");
  const apps = inferApplications(c).join("、");
  const patent = c.patent_num ? `工商画像记录专利${c.patent_num}件` : "";
  const soft = c.copyrights_s_num ? `软件著作权${c.copyrights_s_num}件` : "";
  const ip = [patent, soft].filter(Boolean).join("，");
  const scale = [c.enterprise_above_class, c.social_security_num ? `工商参保人数${c.social_security_num}人` : ""].filter(Boolean).join("，");
  if (c.insights && (c.insights.tech || c.insights.market || c.insights.layout)) {
    return {
      "基本情况": `${c.full}${c.start_date ? `成立于${String(c.start_date).slice(0,4)}年` : ""}${c.reg_capi ? `，注册资本${c.reg_capi}` : ""}${c.address ? `，注册地位于${c.address}` : ""}。`,
      "技术与产品": c.insights.tech || "主营产品以公开披露为准。",
      "市场与产能": c.insights.market || "市场与产能以公开披露为准。",
      "产能布局": c.insights.layout || "产能布局以公开披露为准。",
      "客户与应用": c.insights.layout || `公开客户名单未系统披露。潜在配套对象集中于${apps || "相关产业"}领域。`
    };
  }
  return {
    "基本情况": `${c.full}${c.start_date ? `成立于${String(c.start_date).slice(0,4)}年` : ""}${c.reg_capi ? `，注册资本${c.reg_capi}` : ""}${c.address ? `，注册地位于${c.address}` : ""}。`,
    "技术与产品": `${products ? `核心产品和服务包括${products}。` : "主营产品以公开披露为准。"}${items ? `主要对应${items}等产业链环节。` : ""}${ip ? `${ip}。` : "专利、研发投入等细项以企业年报和官网披露为准。"}`,
    "市场与产能": `${apps ? `产品和服务主要面向${apps}等方向。` : "应用方向以公开披露为准。"}${scale ? `公开工商信息显示，公司为${scale}。` : ""}具体产能、产量和市占率未见统一公开口径时不作推断。`,
    "产能布局": `注册及主要经营地位于${c.address || "公开披露地址"}。生产基地、区域中心和扩产计划需以年报、公告、官网或实地尽调进一步核验。`,
    "客户与应用": `公开客户名单未系统披露。从产业链位置看，潜在配套对象集中于${apps || "相关产业"}领域及${items || "对应环节"}上下游企业。`
  };
}

function selectCompany(short) {
  state.company = short;
  renderMarkers(false);
  const c = data.companies.find(x => x.short === short);
  if (!c) return;
  const roles = c.roles.map(r => `${r.industry}产业链${r.stream}“${r.item}”`);
  const sections = insightSections(c);
  $("detailPanel").innerHTML = `
    <div class="eyebrow">企业详情</div>
    <h2>${esc(c.full)}</h2>
    <div class="subtle">${esc(c.short)} · ${esc(c.precision || "注册地址位置")}</div>
    <div class="badge-row">${roles.map(x => `<span class="badge">${esc(x)}</span>`).join("")}</div>
    <div class="detail-cards">
      ${Object.entries(sections).map(([k,v]) => `<section class="detail-card"><h3>${esc(k)}</h3><p>${esc(v)}</p></section>`).join("")}
    </div>
    <h3>工商与上市信息</h3>
    <div class="info-list">
      ${infoRow("成立时间", c.start_date)}
      ${infoRow("注册资本", c.reg_capi)}
      ${infoRow("上市状态", c.listedsector ? `${c.listedsector}${c.listed}` : c.listed)}
      ${infoRow("所属行业", [c.industry_2, c.industry_3].filter(Boolean).join(" / "))}
    </div>
    <h3>国家级称号</h3>${badgeList(c.honors)}
    <h3>权威行业榜单</h3>${badgeList(c.rankings, true)}
    <h3>核验口径</h3><div class="subtle">工商信息、知识产权、榜单和荣誉称号来自Moss企业画像及公开权威资料；未公开产能、客户不作推断。</div>`;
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
    <button type="button" id="clearItem" class="outline-button">清除环节筛选，查看全链企业</button>
    <h3>对应企业</h3>
    ${companies.map(c => `<button type="button" class="company-link" data-short="${esc(c.short)}"><b>${esc(c.short)}</b><br><span class="subtle">${esc(c.full)}</span></button>`).join("")}
    <h3>环节说明</h3>
    <div class="subtle">当前地图只显示本环节企业。清除环节筛选后，地图显示${esc(sel.industry)}产业链上中下游全部企业。</div>`;
  $("clearItem").addEventListener("click", () => {
    state.item = null;
    state.company = null;
    renderAll(true);
  });
  $("detailPanel").querySelectorAll(".company-link").forEach(btn => btn.addEventListener("click", () => selectCompany(btn.dataset.short)));
}

function renderChainDetail() {
  const chain = data.chains.find(ch => ch.name === state.chain);
  if (!chain) return false;
  const visible = data.companies.filter(companyMatches);
  const counts = chain.streams.map(st => {
    const items = st.sections.flatMap(sec => sec.items);
    const names = new Set(items.flatMap(it => it.companies));
    return { stream: st.stream, items: items.length, companies: names.size };
  });
  $("detailPanel").innerHTML = `
    <div class="eyebrow">产业链视图</div>
    <h2>${esc(state.chain)}产业链</h2>
    <div class="subtle">当前地图显示该产业链上游、中游、下游全部重点企业。</div>
    <div class="stream-stats">${counts.map(x => `<div><b>${esc(x.stream)}</b><strong>${x.companies}</strong><span>${x.items}个环节</span></div>`).join("")}</div>
    <h3>使用方式</h3>
    <div class="subtle">点击左侧具体环节可进一步筛选；点击地图企业名称或圆点可查看企业详情。再次点击顶部“全部”可恢复四产业总览。</div>
    <h3>当前企业</h3>
    <div class="badge-row">${visible.slice(0, 24).map(c => `<span class="badge">${esc(c.short)}</span>`).join("")}</div>
    <div class="subtle">共${visible.length}户，完整名单可通过左侧环节逐项查看。</div>`;
  return true;
}

function renderDefaultDetail() {
  if (state.chain !== "全部" && !state.item && renderChainDetail()) return;
  const visible = data.companies.filter(companyMatches);
  $("detailPanel").innerHTML = `<div class="detail-empty">
    <strong>选择产业链、环节或地图企业</strong>
    <div>顶部选择产业链后，地图显示该产业链上中下游全部企业；左侧点击具体环节可进一步筛选。</div>
    <div class="badge-row" style="margin-top:18px"><span class="badge">当前 ${visible.length} 家企业</span><span class="badge gold">企业名称随产业链视图显示</span></div>
  </div>`;
}

function renderRelationChart() {
  const el = $("relationChart");
  const lanes = industries.map(ind => `
    <div class="lane-row" style="--lane:${industryColors[ind]}">
      <div class="lane-name">${esc(ind)}</div>
      <div class="lane-flow"><span>上游</span><i></i><span>中游</span><i></i><span>下游</span></div>
    </div>`).join("");
  const cards = data.relations.map((rel, idx) => `
    <div class="relation-card ${rel.type === "赋能" ? "enable" : "support"}">
      <b>${idx + 1}. ${esc(rel.from)} → ${esc(rel.to)}</b>
      <span>${esc(rel.type)}</span>
      <p>${esc(rel.label)}</p>
    </div>`).join("");
  el.innerHTML = `<div class="relation-board">
    <div class="lane-panel">
      <div class="panel-title">四大产业链上中下游泳道</div>
      ${lanes}
      <div class="lane-note">每条产业链内部按“上游—中游—下游”传导；跨产业关系在右侧按支撑、赋能两类列示，避免交叉线遮挡。</div>
    </div>
    <div class="cross-panel"><div class="panel-title">跨产业支撑与赋能关系</div>${cards}</div>
  </div>`;
}

function renderAll(fitBounds = true) {
  renderStats();
  renderTree();
  renderMarkers(fitBounds);
  if (!state.company && !state.item) renderDefaultDetail();
  if ($("relationDrawer").classList.contains("open")) renderRelationChart();
}

function bindEvents() {
  $("searchInput").addEventListener("input", e => {
    state.search = e.target.value;
    state.company = null;
    renderStats();
    renderMarkers(true);
    renderDefaultDetail();
  });
  $("clearFilter").addEventListener("click", () => {
    state.chain = "全部";
    state.item = null;
    state.search = "";
    state.company = null;
    $("searchInput").value = "";
    initNav();
    renderAll(true);
  });
  $("toggleRelations").addEventListener("click", () => {
    $("relationDrawer").classList.add("open");
    setTimeout(renderRelationChart, 40);
  });
  $("closeRelations").addEventListener("click", () => $("relationDrawer").classList.remove("open"));
  window.addEventListener("resize", () => renderRelationChart());
}

fetch("data.json")
  .then(r => r.json())
  .then(json => {
    data = json;
    initNav();
    initMap();
    bindEvents();
    renderAll(true);
    if (urlParams.get("relations") === "open") {
      $("relationDrawer").classList.add("open");
      setTimeout(renderRelationChart, 40);
    }
  })
  .catch(err => {
    $("detailPanel").innerHTML = `<div class="detail-empty"><strong>数据加载失败</strong><div>${esc(err.message)}</div></div>`;
  });
