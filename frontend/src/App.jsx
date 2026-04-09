import React, { useEffect, useMemo, useState } from "react";
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from "recharts";

const API_BASE = import.meta.env.VITE_API_BASE || "http://localhost:5000";

const DEFAULT_WATCHLIST = [
  "AAPL",
  "MSFT",
  "NVDA",
  "GOOGL",
  "AMZN",
  "TSLA",
  "META",
  "BTC-USD",
  "ETH-USD",
  "SOL-USD",
];

function fmtMoney(value) {
  if (value == null || Number.isNaN(value)) return "—";
  return `$${Number(value).toFixed(2)}`;
}

function fmtLargeMoney(value) {
  if (value == null || Number.isNaN(value)) return "—";
  const abs = Math.abs(value);
  if (abs >= 1e12) return `$${(value / 1e12).toFixed(2)}T`;
  if (abs >= 1e9) return `$${(value / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `$${(value / 1e6).toFixed(2)}M`;
  return `$${Number(value).toFixed(2)}`;
}

function fmtPercent(value) {
  if (value == null || Number.isNaN(value)) return "—";
  return `${Number(value).toFixed(2)}%`;
}

function rollingAverage(data, key, window) {
  return data.map((_, index) => {
    const slice = data.slice(Math.max(0, index - window + 1), index + 1);
    const values = slice
      .map((x) => Number(x[key]))
      .filter((x) => !Number.isNaN(x));
    const avg = values.length
      ? values.reduce((a, b) => a + b, 0) / values.length
      : null;
    return avg;
  });
}

function buildChartData(history) {
  if (!Array.isArray(history)) return [];
  const smaShort = rollingAverage(history, "close", 4);
  const smaLong = rollingAverage(history, "close", 10);

  return history.map((item, index) => ({
    ...item,
    smaShort: smaShort[index],
    smaLong: smaLong[index],
  }));
}

function getSignal(quote) {
  if (!quote) return "Watch";

  let score = 0;
  if (quote.price > quote.sma50) score += 1;
  if (quote.price > quote.sma200) score += 1;
  if (quote.sma50 > quote.sma200) score += 1;
  if ((quote.change_pct ?? 0) > 0) score += 1;

  if (score >= 4) return "Strong Buy";
  if (score >= 3) return "Buy";
  if (score >= 2) return "Hold";
  return "Watch";
}

function signalStyle(signal) {
  if (signal === "Strong Buy") return { background: "#dcfce7", color: "#166534" };
  if (signal === "Buy") return { background: "#dbeafe", color: "#1d4ed8" };
  if (signal === "Hold") return { background: "#fef3c7", color: "#92400e" };
  return { background: "#e2e8f0", color: "#475569" };
}

function cardStyle() {
  return {
    background: "#ffffff",
    border: "1px solid #e2e8f0",
    borderRadius: 26,
    boxShadow: "0 10px 30px rgba(15,23,42,0.04)",
  };
}

function subCardStyle(colorA = "#eff6ff", colorB = "#ffffff") {
  return {
    background: `linear-gradient(135deg, ${colorA} 0%, ${colorB} 100%)`,
    border: "1px solid #e2e8f0",
    borderRadius: 20,
    padding: 16,
  };
}

function buttonStyle(active = false) {
  return {
    padding: "10px 14px",
    borderRadius: 14,
    border: active ? "none" : "1px solid #cbd5e1",
    background: active ? "#0f172a" : "#ffffff",
    color: active ? "#ffffff" : "#0f172a",
    fontWeight: 700,
    cursor: "pointer",
  };
}

function inputStyle() {
  return {
    width: "100%",
    padding: "12px 14px",
    borderRadius: 14,
    border: "1px solid #cbd5e1",
    background: "#ffffff",
    outline: "none",
    fontSize: 14,
    boxSizing: "border-box",
  };
}

function StatCard({ label, value, sub, color }) {
  return (
    <div style={subCardStyle(color || "#f8fafc", "#ffffff")}>
      <div
        style={{
          fontSize: 12,
          color: "#64748b",
          marginBottom: 8,
          textTransform: "uppercase",
          letterSpacing: 0.6,
        }}
      >
        {label}
      </div>
      <div style={{ fontSize: 28, fontWeight: 800, color: "#0f172a" }}>{value}</div>
      <div style={{ fontSize: 12, color: "#64748b", marginTop: 6 }}>{sub}</div>
    </div>
  );
}

export default function App() {
  const [watchlist, setWatchlist] = useState(DEFAULT_WATCHLIST);
  const [ticker, setTicker] = useState("AAPL");
  const [input, setInput] = useState("");
  const [search, setSearch] = useState("");
  const [quote, setQuote] = useState(null);
  const [history, setHistory] = useState([]);
  const [financials, setFinancials] = useState([]);
  const [tab, setTab] = useState("overview");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const filteredWatchlist = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return watchlist;
    return watchlist.filter((item) => item.toLowerCase().includes(q));
  }, [watchlist, search]);

  const chartData = useMemo(() => buildChartData(history), [history]);

  async function loadTicker(symbol) {
    if (!symbol) return;
    setLoading(true);
    setError("");

    try {
      const [quoteRes, historyRes, financialsRes] = await Promise.all([
        fetch(`${API_BASE}/api/quote?symbol=${encodeURIComponent(symbol)}`),
        fetch(
          `${API_BASE}/api/history?symbol=${encodeURIComponent(
            symbol
          )}&range=1y&interval=1wk`
        ),
        fetch(`${API_BASE}/api/financials?symbol=${encodeURIComponent(symbol)}`),
      ]);

      const quoteJson = await quoteRes.json();
      const historyJson = await historyRes.json();
      const financialsJson = await financialsRes.json();

      if (!quoteRes.ok) {
        throw new Error(quoteJson.error || "Could not load quote data.");
      }

      setQuote(quoteJson);
      setHistory(Array.isArray(historyJson) ? historyJson : []);
      setFinancials(Array.isArray(financialsJson) ? financialsJson : []);
    } catch (err) {
      setError(err.message || "Could not connect to backend.");
      setQuote(null);
      setHistory([]);
      setFinancials([]);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadTicker(ticker);
  }, [ticker]);

  function addTicker() {
    const value = input.trim().toUpperCase();
    if (!value) return;
    if (!watchlist.includes(value)) setWatchlist((prev) => [value, ...prev]);
    setTicker(value);
    setInput("");
  }

  const signal = getSignal(quote);
  const positive = (quote?.change_pct ?? 0) >= 0;
  const signalColors = signalStyle(signal);

  return (
    <div
      style={{
        minHeight: "100vh",
        background: "linear-gradient(180deg, #eff6ff 0%, #f8fafc 35%, #ffffff 100%)",
        color: "#0f172a",
        fontFamily: "Arial, sans-serif",
      }}
    >
      <div style={{ maxWidth: 1480, margin: "0 auto", padding: 20 }}>
        <div
          style={{
            ...cardStyle(),
            padding: 28,
            marginBottom: 20,
            background: "linear-gradient(135deg, #0f172a 0%, #1d4ed8 60%, #38bdf8 100%)",
            color: "white",
            border: "none",
          }}
        >
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              gap: 20,
              flexWrap: "wrap",
            }}
          >
            <div>
              <div style={{ fontSize: 12, letterSpacing: 1.4, opacity: 0.82 }}>
                AI STOCK ANALYSIS
              </div>
              <div style={{ fontSize: 42, fontWeight: 800, marginTop: 8 }}>
                Qualtrim + TradingView + AI
              </div>
              <div
                style={{
                  marginTop: 10,
                  fontSize: 15,
                  opacity: 0.9,
                  maxWidth: 760,
                }}
              >
                Better research workflow with company overview, financial charts,
                technical context, and AI commentary in one clean app.
              </div>
            </div>

            <div style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
              <button
                onClick={() => loadTicker(ticker)}
                style={{
                  ...buttonStyle(false),
                  border: "none",
                  background: "rgba(255,255,255,0.12)",
                  color: "white",
                }}
              >
                {loading ? "Refreshing..." : "Refresh"}
              </button>
            </div>
          </div>
        </div>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "280px 1fr",
            gap: 20,
          }}
        >
          <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
            <div style={{ ...cardStyle(), padding: 18 }}>
              <div style={{ fontSize: 22, fontWeight: 800, marginBottom: 14 }}>
                Watchlist
              </div>

              <div style={{ marginBottom: 10 }}>
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search watchlist"
                  style={inputStyle()}
                />
              </div>

              <div style={{ display: "flex", gap: 8, marginBottom: 14 }}>
                <input
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  placeholder="Add ticker"
                  style={inputStyle()}
                />
                <button onClick={addTicker} style={buttonStyle(true)}>
                  Add
                </button>
              </div>

              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  gap: 8,
                  maxHeight: 480,
                  overflowY: "auto",
                }}
              >
                {filteredWatchlist.map((item) => (
                  <button
                    key={item}
                    onClick={() => setTicker(item)}
                    style={{
                      textAlign: "left",
                      borderRadius: 14,
                      padding: "12px 14px",
                      border:
                        ticker === item ? "1px solid #93c5fd" : "1px solid #e2e8f0",
                      background:
                        ticker === item
                          ? "linear-gradient(135deg, #dbeafe 0%, #eff6ff 100%)"
                          : "#ffffff",
                      color: "#0f172a",
                      cursor: "pointer",
                      fontWeight: 700,
                    }}
                  >
                    {item}
                  </button>
                ))}
              </div>
            </div>

            <div style={{ ...cardStyle(), padding: 18 }}>
              <div style={{ fontSize: 20, fontWeight: 800, marginBottom: 12 }}>
                AI Commentary
              </div>
              <div style={{ fontSize: 14, lineHeight: 1.8, color: "#475569" }}>
                {quote?.ai_summary || "Select a ticker to load AI commentary."}
              </div>
            </div>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
            {error ? (
              <div
                style={{
                  borderRadius: 20,
                  background: "#fef2f2",
                  border: "1px solid #fecaca",
                  color: "#b91c1c",
                  padding: 14,
                }}
              >
                {error}
              </div>
            ) : null}

            <div style={{ ...cardStyle(), padding: 24 }}>
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "flex-start",
                  gap: 20,
                  flexWrap: "wrap",
                }}
              >
                <div>
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 12,
                      flexWrap: "wrap",
                    }}
                  >
                    <div style={{ fontSize: 42, fontWeight: 800 }}>
                      {quote?.symbol || ticker}
                    </div>
                    <div
                      style={{
                        padding: "7px 12px",
                        borderRadius: 999,
                        fontSize: 13,
                        fontWeight: 800,
                        background: signalColors.background,
                        color: signalColors.color,
                      }}
                    >
                      {signal}
                    </div>
                  </div>

                  <div style={{ marginTop: 6, color: "#64748b", fontSize: 14 }}>
                    Live quote with trend summary and yearly range.
                  </div>

                  <div
                    style={{
                      marginTop: 20,
                      display: "flex",
                      alignItems: "center",
                      gap: 14,
                      flexWrap: "wrap",
                    }}
                  >
                    <div style={{ fontSize: 46, fontWeight: 800 }}>
                      {fmtMoney(quote?.price)}
                    </div>
                    <div
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 6,
                        borderRadius: 999,
                        padding: "7px 12px",
                        fontSize: 14,
                        fontWeight: 800,
                        background: positive ? "#dcfce7" : "#fef2f2",
                        color: positive ? "#166534" : "#b91c1c",
                      }}
                    >
                      {fmtPercent(quote?.change_pct)}
                    </div>
                  </div>
                </div>

                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(4, minmax(120px, 1fr))",
                    gap: 12,
                    minWidth: 520,
                  }}
                >
                  <StatCard
                    label="52W High"
                    value={fmtMoney(quote?.high_52w)}
                    sub="Upper range"
                    color="#dbeafe"
                  />
                  <StatCard
                    label="52W Low"
                    value={fmtMoney(quote?.low_52w)}
                    sub="Lower range"
                    color="#fee2e2"
                  />
                  <StatCard
                    label="SMA 50"
                    value={fmtMoney(quote?.sma50)}
                    sub="Short trend"
                    color="#ecfccb"
                  />
                  <StatCard
                    label="SMA 200"
                    value={fmtMoney(quote?.sma200)}
                    sub="Long trend"
                    color="#ede9fe"
                  />
                </div>
              </div>
            </div>

            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(4, 1fr)",
                gap: 16,
              }}
            >
              <StatCard
                label="Market Cap"
                value={fmtLargeMoney(quote?.market_cap)}
                sub="Company size"
                color="#eff6ff"
              />
              <StatCard
                label="Revenue Growth"
                value={fmtPercent(quote?.revenue_growth)}
                sub="Latest growth"
                color="#dcfce7"
              />
              <StatCard
                label="Free Cash Flow"
                value={fmtLargeMoney(quote?.fcf)}
                sub="Cash generation"
                color="#fef3c7"
              />
              <StatCard
                label="Trend Signal"
                value={signal}
                sub="Price vs averages"
                color="#e0f2fe"
              />
            </div>

            <div style={{ ...cardStyle(), padding: 24 }}>
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: 10,
                  flexWrap: "wrap",
                  marginBottom: 18,
                }}
              >
                <div style={{ fontSize: 24, fontWeight: 800 }}>Charts</div>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <button
                    onClick={() => setTab("overview")}
                    style={buttonStyle(tab === "overview")}
                  >
                    {tab === "overview" ? "Overview ✓" : "Overview"}
                  </button>
                  <button
                    onClick={() => setTab("trend")}
                    style={buttonStyle(tab === "trend")}
                  >
                    {tab === "trend" ? "Trend ✓" : "Trend"}
                  </button>
                  <button
                    onClick={() => setTab("financials")}
                    style={buttonStyle(tab === "financials")}
                  >
                    {tab === "financials" ? "Financials ✓" : "Financials"}
                  </button>
                </div>
              </div>

              {tab === "overview" && (
                <div style={{ height: 420 }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={chartData}>
                      <defs>
                        <linearGradient id="priceFill" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#2563eb" stopOpacity={0.28} />
                          <stop offset="95%" stopColor="#2563eb" stopOpacity={0.03} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid stroke="#e2e8f0" vertical={false} />
                      <XAxis
                        dataKey="date"
                        tick={{ fontSize: 12, fill: "#64748b" }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <YAxis
                        tick={{ fontSize: 12, fill: "#64748b" }}
                        axisLine={false}
                        tickLine={false}
                        domain={["auto", "auto"]}
                      />
                      <Tooltip />
                      <Legend />
                      <Area
                        type="monotone"
                        dataKey="close"
                        name="Price"
                        stroke="#0f172a"
                        fillOpacity={1}
                        fill="url(#priceFill)"
                        strokeWidth={2.5}
                      />
                      <Line
                        type="monotone"
                        dataKey="smaShort"
                        name="Trend Short"
                        stroke="#16a34a"
                        strokeWidth={2}
                        dot={false}
                      />
                      <Line
                        type="monotone"
                        dataKey="smaLong"
                        name="Trend Long"
                        stroke="#f59e0b"
                        strokeWidth={2}
                        dot={false}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              )}

              {tab === "trend" && (
                <div style={{ height: 420 }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={chartData}>
                      <CartesianGrid stroke="#e2e8f0" vertical={false} />
                      <XAxis
                        dataKey="date"
                        tick={{ fontSize: 12, fill: "#64748b" }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <YAxis
                        tick={{ fontSize: 12, fill: "#64748b" }}
                        axisLine={false}
                        tickLine={false}
                        domain={["auto", "auto"]}
                      />
                      <Tooltip />
                      <Legend />
                      <Line
                        type="monotone"
                        dataKey="close"
                        name="Close"
                        stroke="#2563eb"
                        strokeWidth={3}
                        dot={false}
                      />
                      <Line
                        type="monotone"
                        dataKey="smaShort"
                        name="Short Trend"
                        stroke="#22c55e"
                        strokeWidth={2.5}
                        dot={false}
                      />
                      <Line
                        type="monotone"
                        dataKey="smaLong"
                        name="Long Trend"
                        stroke="#a855f7"
                        strokeWidth={2.5}
                        dot={false}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              )}

              {tab === "financials" && (
                <div style={{ height: 420 }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={financials}>
                      <CartesianGrid stroke="#e2e8f0" vertical={false} />
                      <XAxis
                        dataKey="year"
                        tick={{ fontSize: 12, fill: "#64748b" }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <YAxis
                        tick={{ fontSize: 12, fill: "#64748b" }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <Tooltip />
                      <Legend />
                      <Bar
                        dataKey="revenue"
                        name="Revenue"
                        fill="#2563eb"
                        radius={[8, 8, 0, 0]}
                      />
                      <Bar
                        dataKey="net"
                        name="Net Income"
                        fill="#22c55e"
                        radius={[8, 8, 0, 0]}
                      />
                      <Bar
                        dataKey="fcf"
                        name="FCF"
                        fill="#f59e0b"
                        radius={[8, 8, 0, 0]}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}