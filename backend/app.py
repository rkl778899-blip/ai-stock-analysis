from __future__ import annotations

from dataclasses import dataclass
from typing import Any

import math

import numpy as np
import pandas as pd
import yfinance as yf
from flask import Flask, jsonify, request
from flask_cors import CORS

app = Flask(__name__)
CORS(app)


def safe_float(value: Any) -> float | None:
    try:
        if value is None:
            return None
        if isinstance(value, (float, int, np.floating, np.integer)):
            if math.isnan(float(value)):
                return None
            return float(value)
        return float(value)
    except Exception:
        return None


def clean_for_json(value: Any) -> Any:
    if isinstance(value, dict):
        return {k: clean_for_json(v) for k, v in value.items()}
    if isinstance(value, list):
        return [clean_for_json(v) for v in value]
    if isinstance(value, tuple):
        return [clean_for_json(v) for v in value]
    if isinstance(value, (np.integer,)):
        return int(value)
    if isinstance(value, (np.floating, float)):
        if np.isnan(value) or np.isinf(value):
            return None
        return float(value)
    if pd.isna(value):
        return None
    return value


def normalize_history_df(df: pd.DataFrame) -> pd.DataFrame:
    if df is None or df.empty:
        return pd.DataFrame()

    if isinstance(df.columns, pd.MultiIndex):
        df.columns = [col[0] if isinstance(col, tuple) else col for col in df.columns]

    df = df.copy()
    df.columns = [str(c).strip().lower() for c in df.columns]
    df = df.reset_index()

    for candidate in ["date", "datetime"]:
        if candidate in df.columns:
            df["date"] = pd.to_datetime(df[candidate])
            break
    else:
        first_col = df.columns[0]
        df["date"] = pd.to_datetime(df[first_col])

    keep = [c for c in ["date", "open", "high", "low", "close", "volume"] if c in df.columns]
    df = df[keep].copy()
    df = df.dropna(subset=["close"])
    df = df.sort_values("date").reset_index(drop=True)
    return df


def calculate_rsi(close: pd.Series, period: int = 14) -> pd.Series:
    delta = close.diff()
    gain = delta.clip(lower=0)
    loss = -delta.clip(upper=0)

    avg_gain = gain.ewm(alpha=1 / period, min_periods=period, adjust=False).mean()
    avg_loss = loss.ewm(alpha=1 / period, min_periods=period, adjust=False).mean()

    rs = avg_gain / avg_loss.replace(0, np.nan)
    rsi = 100 - (100 / (1 + rs))
    return rsi.bfill()


def calculate_macd(close: pd.Series) -> tuple[pd.Series, pd.Series, pd.Series]:
    ema12 = close.ewm(span=12, adjust=False).mean()
    ema26 = close.ewm(span=26, adjust=False).mean()
    macd = ema12 - ema26
    signal = macd.ewm(span=9, adjust=False).mean()
    hist = macd - signal
    return macd, signal, hist


def nearest_support_resistance(df: pd.DataFrame, window: int = 20) -> tuple[float | None, float | None]:
    if df.empty or len(df) < 5:
        return None, None

    recent = df.tail(window)
    current = safe_float(recent["close"].iloc[-1])
    if current is None:
        return None, None

    lows_below = recent.loc[recent["low"] < current, "low"]
    highs_above = recent.loc[recent["high"] > current, "high"]

    support = safe_float(lows_below.max()) if not lows_below.empty else None
    resistance = safe_float(highs_above.min()) if not highs_above.empty else None
    return support, resistance


def build_ai_summary(data: dict[str, Any]) -> str:
    symbol = data.get("symbol", "This asset")
    name = data.get("name") or symbol
    price = data.get("price")
    sma50 = data.get("sma50")
    sma200 = data.get("sma200")
    rsi = data.get("rsi")
    macd = data.get("macd")
    macd_signal = data.get("macd_signal")
    support = data.get("support")
    resistance = data.get("resistance")

    above50 = price is not None and sma50 is not None and price > sma50
    above200 = price is not None and sma200 is not None and price > sma200
    macd_bullish = macd is not None and macd_signal is not None and macd > macd_signal

    trend_text = (
        f"{name} is trading {'above' if above50 else 'below'} its 50-day average and "
        f"{'above' if above200 else 'below'} its 200-day average."
        if price is not None and sma50 is not None and sma200 is not None
        else f"{name} has incomplete moving-average data right now."
    )

    if rsi is None:
        rsi_text = "RSI is unavailable."
    elif rsi >= 70:
        rsi_text = f"RSI is {rsi:.1f}, which suggests overbought conditions."
    elif rsi <= 35:
        rsi_text = f"RSI is {rsi:.1f}, which suggests oversold conditions."
    else:
        rsi_text = f"RSI is {rsi:.1f}, which looks neutral to constructive."

    macd_text = (
        "MACD is bullish."
        if macd_bullish
        else "MACD is bearish or neutral."
        if macd is not None and macd_signal is not None
        else "MACD is unavailable."
    )

    levels = []
    if support is not None:
        levels.append(f"Support is near ${support:.2f}")
    if resistance is not None:
        levels.append(f"Resistance is near ${resistance:.2f}")
    levels_text = ". ".join(levels) + "." if levels else ""

    return f"{trend_text} {rsi_text} {macd_text} {levels_text}".strip()


@dataclass
class QuoteResult:
    quote: dict[str, Any]
    history: pd.DataFrame


def fetch_ticker(symbol: str) -> yf.Ticker:
    return yf.Ticker(symbol)


def get_history(symbol: str, period: str = "1y", interval: str = "1d") -> pd.DataFrame:
    ticker = fetch_ticker(symbol)
    df = ticker.history(period=period, interval=interval, auto_adjust=False)
    return normalize_history_df(df)


def get_quote(symbol: str) -> QuoteResult:
    ticker = fetch_ticker(symbol)
    info = ticker.info or {}
    hist = get_history(symbol, period="1y", interval="1d")

    if hist.empty:
        raise ValueError(f"No history returned for {symbol}")

    hist["sma50"] = hist["close"].rolling(50).mean()
    hist["sma100"] = hist["close"].rolling(100).mean()
    hist["sma200"] = hist["close"].rolling(200).mean()
    hist["rsi"] = calculate_rsi(hist["close"])
    macd, macd_signal, macd_hist = calculate_macd(hist["close"])
    hist["macd"] = macd
    hist["macd_signal"] = macd_signal
    hist["macd_hist"] = macd_hist

    latest = hist.iloc[-1]
    previous_close = safe_float(hist["close"].iloc[-2]) if len(hist) > 1 else None
    current_price = safe_float(latest["close"])
    change_pct = None
    if current_price is not None and previous_close not in (None, 0):
        change_pct = ((current_price - previous_close) / previous_close) * 100

    support, resistance = nearest_support_resistance(hist)

    revenue_growth_raw = safe_float(info.get("revenueGrowth"))

    quote = {
        "symbol": symbol.upper(),
        "name": info.get("shortName") or info.get("longName") or symbol.upper(),
        "price": current_price,
        "change_pct": change_pct,
        "market_cap": safe_float(info.get("marketCap")),
        "pe": safe_float(info.get("trailingPE")) or safe_float(info.get("forwardPE")),
        "revenue_growth": revenue_growth_raw * 100 if revenue_growth_raw is not None else None,
        "fcf": safe_float(info.get("freeCashflow")),
        "high_52w": safe_float(info.get("fiftyTwoWeekHigh")) or safe_float(hist["high"].tail(252).max()),
        "low_52w": safe_float(info.get("fiftyTwoWeekLow")) or safe_float(hist["low"].tail(252).min()),
        "sma50": safe_float(latest.get("sma50")),
        "sma100": safe_float(latest.get("sma100")),
        "sma200": safe_float(latest.get("sma200")),
        "rsi": safe_float(latest.get("rsi")),
        "macd": safe_float(latest.get("macd")),
        "macd_signal": safe_float(latest.get("macd_signal")),
        "support": support,
        "resistance": resistance,
        "ai_summary": "",
    }
    quote["ai_summary"] = build_ai_summary(quote)

    return QuoteResult(quote=clean_for_json(quote), history=hist)


def get_financials(symbol: str) -> list[dict[str, Any]]:
    ticker = fetch_ticker(symbol)

    annual = ticker.financials
    cashflow = ticker.cashflow

    if annual is None or annual.empty:
        return []

    annual = annual.copy()
    if isinstance(annual.columns, pd.MultiIndex):
        annual.columns = [c[0] if isinstance(c, tuple) else c for c in annual.columns]

    years = list(annual.columns)
    rows: list[dict[str, Any]] = []

    for dt in years[:6]:
        year_label = pd.to_datetime(dt).strftime("%Y")
        revenue = None
        net = None
        fcf = None

        for revenue_key in ["Total Revenue", "Operating Revenue", "Revenue"]:
            if revenue_key in annual.index:
                revenue = safe_float(annual.loc[revenue_key, dt])
                if revenue is not None:
                    break

        for net_key in [
            "Net Income",
            "Net Income Common Stockholders",
            "Net Income From Continuing Operation Net Minority Interest",
        ]:
            if net_key in annual.index:
                net = safe_float(annual.loc[net_key, dt])
                if net is not None:
                    break

        if cashflow is not None and not cashflow.empty and dt in cashflow.columns:
            cfo = None
            capex = None

            for cfo_key in [
                "Operating Cash Flow",
                "Cash Flow From Continuing Operating Activities",
            ]:
                if cfo_key in cashflow.index:
                    cfo = safe_float(cashflow.loc[cfo_key, dt])
                    if cfo is not None:
                        break

            for capex_key in ["Capital Expenditure", "Capital Expenditure Reported"]:
                if capex_key in cashflow.index:
                    capex = safe_float(cashflow.loc[capex_key, dt])
                    if capex is not None:
                        break

            if cfo is not None:
                fcf = cfo - abs(capex or 0)

        rows.append(
            {
                "year": year_label,
                "revenue": round(revenue / 1e9, 2) if revenue is not None else None,
                "net": round(net / 1e9, 2) if net is not None else None,
                "fcf": round(fcf / 1e9, 2) if fcf is not None else None,
            }
        )

    rows = list(reversed(rows))
    return clean_for_json(rows)


def get_history_payload(symbol: str, range_: str = "6mo", interval: str = "1wk") -> list[dict[str, Any]]:
    df = get_history(symbol, period=range_, interval=interval)
    if df.empty:
        return []

    payload = []
    for _, row in df.iterrows():
        payload.append(
            {
                "date": row["date"].strftime("%b %Y" if interval.endswith(("wk", "mo")) else "%Y-%m-%d"),
                "open": safe_float(row.get("open")),
                "high": safe_float(row.get("high")),
                "low": safe_float(row.get("low")),
                "close": safe_float(row.get("close")),
                "volume": round((safe_float(row.get("volume")) or 0) / 1_000_000, 2),
            }
        )

    return clean_for_json(payload)


@app.get("/")
def home() -> Any:
    return jsonify(
        {
            "message": "AI Stock Analysis backend is running.",
            "routes": [
                "/api/quote?symbol=AAPL",
                "/api/history?symbol=AAPL&range=1y&interval=1wk",
                "/api/financials?symbol=AAPL",
            ],
        }
    )


@app.get("/api/quote")
def api_quote() -> Any:
    symbol = request.args.get("symbol", "AAPL").strip().upper()
    try:
        result = get_quote(symbol)
        return jsonify(result.quote)
    except Exception as exc:
        return jsonify({"error": str(exc), "symbol": symbol}), 400


@app.get("/api/history")
def api_history() -> Any:
    symbol = request.args.get("symbol", "AAPL").strip().upper()
    range_ = request.args.get("range", "1y")
    interval = request.args.get("interval", "1wk")
    try:
        payload = get_history_payload(symbol, range_=range_, interval=interval)
        return jsonify(payload)
    except Exception as exc:
        return jsonify({"error": str(exc), "symbol": symbol}), 400


@app.get("/api/financials")
def api_financials() -> Any:
    symbol = request.args.get("symbol", "AAPL").strip().upper()
    try:
        payload = get_financials(symbol)
        return jsonify(payload)
    except Exception as exc:
        return jsonify({"error": str(exc), "symbol": symbol}), 400


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=5000, debug=True)