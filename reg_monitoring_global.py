import base64
from datetime import datetime, timedelta, timezone
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from email.utils import formataddr
import hashlib
import html
import os
import re
import smtplib
import sys
import time
import traceback
from urllib.parse import urljoin, urlparse
import urllib3

from bs4 import BeautifulSoup
from playwright.sync_api import sync_playwright
import requests

urllib3.disable_warnings(urllib3.exceptions.InsecureRequestWarning)

# ==========================================
# 0. Account & Environment Configuration
# ==========================================
SUPABASE_URL = os.environ.get("SUPABASE_URL", "https://vdsgczytxokselfcqwmu.supabase.co").rstrip("/")
SUPABASE_SECRET_KEY = (
    os.environ.get("SUPABASE_SECRET_KEY")
    or os.environ.get("SUPABASE_SERVICE_ROLE_KEY")
    or ""
)
WORKSPACE_URL = "https://a2mds.com/tools/workspace"

SMTP_SERVER = os.environ.get("SMTP_SERVER", "smtp.gmail.com")
SMTP_PORT = int(os.environ.get("SMTP_PORT", 465))
GMAIL_SENDER = os.environ.get("ALERT_EMAIL_SENDER")
GMAIL_APP_PASSWORD = os.environ.get("ALERT_EMAIL_PASSWORD")
RECIPIENT_EMAIL = os.environ.get("ALERT_EMAIL_RECEIVER")

SENDER_NAME = os.environ.get("SENDER_NAME", "Regulatory Monitoring (Global)")

HTTP_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) "
        "Chrome/128.0.0.0 Safari/537.36"
    ),
    "Accept": "application/json, text/xml, */*",
    "Accept-Language": "ko-KR,ko;q=0.9,en-US;q=0.8,en;q=0.7",
}

MAX_SCAN_COUNT = int(os.environ.get("MAX_SCAN_COUNT", 5))

CHANNEL_BASE_URLS = {
    "RMI News": "https://www.responsiblemineralsinitiative.org/news/",
    "EU CAHRA": "https://www.cahraslist.net/cahras",
    "RMI CMRT": "https://www.responsiblemineralsinitiative.org/reporting-templates/cmrt/",
    "RMI EMRT": "https://www.responsiblemineralsinitiative.org/reporting-templates/emrt/",
    "RMI AMRT": "https://www.responsiblemineralsinitiative.org/reporting-templates/amrt/",
    "IMDS News": "https://public.mdsystem.com/en/web/imds-public-pages/imds-news",
    "IMDS News (Services)": "https://public.mdsystem.com/en/web/imds-extended-services-news",
    "IMDS Release Notes(Next)": "https://public.mdsystem.com/en/web/imds-public-pages/release-notes-mof-next",
    "IMDS Professional Blog": "https://www.imds-professional.com/en/ipblog/",
    "Assent Content Hub": "https://www.assent.com/resources/content-hub/?pager=1&filter=1&filter_order=newest",
    "Assent Blog": "https://www.assent.com/blog/",
    "CDX News": "https://public.cdxsystem.com/en/web/cdx/news",
    "CDX Updates": "https://public.cdxsystem.com/en/web/cdx/updates-releases",
    "CDX Events": "https://public.cdxsystem.com/en/web/cdx/events",
    "ECHA News": "https://echa.europa.eu/news",
    "COMPASS News": "https://www.compass.or.kr/news/list",
    "EUR-Lex": "https://eur-lex.europa.eu/homepage.html",
    "ECHACHEM": "https://chem.echa.europa.eu/",
}

MAINTENANCE_KEYWORDS = [
    "temporarily not fully available",
    "temporarily unavailable",
    "under maintenance",
    "site maintenance",
    "scheduled maintenance",
    "service unavailable",
    "javascript is disabled",
    "official_journal",
    "점검 중",
    "시스템 점검",
    "서비스 점검",
    "작업 중입니다",
]


# ==========================================
# 0-1. Common Utility Functions
# ==========================================
def generate_unique_key(channel: str, date: str, title: str) -> str:
    clean_channel = channel.strip().replace(" ", "")
    clean_date = date.strip().replace(" ", "")
    title_hash = hashlib.sha256(title.strip().encode("utf-8")).hexdigest()[:10]
    return f"{clean_channel}_{clean_date}_{title_hash}"


def extract_clean_value(val):
    if isinstance(val, list):
        val = val[0] if val else ""
    val = str(val).strip() if val is not None else ""
    return "" if val in ["-", "None", "null", "[]"] else val


def is_maintenance_content(text_content: str) -> bool:
    if not text_content:
        return False
    lower_txt = text_content.lower()
    return any(kw in lower_txt for kw in MAINTENANCE_KEYWORDS)


def check_site_maintenance_pw(page, original_url: str):
    current_url = page.url
    page_text = ""
    try:
        page_text = page.inner_text("body")[:5000]
    except Exception:
        pass

    orig_parsed = urlparse(original_url)
    curr_parsed = urlparse(current_url)

    if orig_parsed.netloc != curr_parsed.netloc:
        return True, "Redirected to external domain"

    if "eur-lex.europa.eu" in orig_parsed.netloc:
        if "/oj/direct-access.html" in curr_parsed.path and "/legal-content/" in orig_parsed.path:
            return True, "Redirected to OJ fallback page"

    if is_maintenance_content(page_text):
        return True, "Maintenance keyword detected in content"

    return False, ""


def parse_oj_date(date_text: str) -> str:
    if not date_text:
        return "미검출"
    cleaned = date_text.strip()
    match = re.search(r"(\d{1,2})\.(\d{1,2})\.(\d{4})", cleaned)
    if match:
        day, month, year = match.groups()
        return f"{year}-{int(month):02d}-{int(day):02d}"
    return "미검출"


# ==========================================
# 1. Supabase REST API Integration
# ==========================================
def get_supabase_headers(prefer: str = ""):
    if not SUPABASE_SECRET_KEY:
        raise ValueError("Environment variable SUPABASE_SECRET_KEY is missing.")
    headers = {
        "apikey": SUPABASE_SECRET_KEY,
        "Authorization": f"Bearer {SUPABASE_SECRET_KEY}",
        "Content-Type": "application/json",
    }
    if prefer:
        headers["Prefer"] = prefer
    return headers


def get_existing_keys_supabase(scan_limit: int = 5000) -> set:
    existing_keys = set()
    page_size = 1000
    base_url = f"{SUPABASE_URL}/rest/v1/ws_industry_updates?select=unique_key&order=id.desc"

    for offset in range(0, scan_limit, page_size):
        end = min(offset + page_size - 1, scan_limit - 1)
        headers = get_supabase_headers()
        headers["Range"] = f"{offset}-{end}"

        resp = requests.get(base_url, headers=headers, timeout=25)
        if resp.status_code == 416:
            break
        resp.raise_for_status()

        rows = resp.json()
        if not rows:
            break

        for r in rows:
            key = str(r.get("unique_key") or "").strip()
            if key:
                existing_keys.add(key)

        if len(rows) < (end - offset + 1):
            break

    return existing_keys


def insert_new_industry_updates_supabase(records: list):
    if not records:
        print(">> No NEW items to insert into 'ws_industry_updates'.", flush=True)
        return

    url = f"{SUPABASE_URL}/rest/v1/ws_industry_updates?on_conflict=unique_key"
    headers = get_supabase_headers(prefer="resolution=ignore-duplicates,return=minimal")
    resp = requests.post(url, headers=headers, json=records, timeout=30)
    if not resp.ok:
        raise RuntimeError(f"Failed to insert into ws_industry_updates ({resp.status_code}): {resp.text}")
    print(f">> Successfully inserted {len(records)} NEW row(s) into 'ws_industry_updates'.", flush=True)


def sync_channels_supabase(region: str, display_rows: list, now_kst_str: str):
    channel_status_map = {}
    channel_url_map = {}
    ordered_channel_names = []

    for r in display_rows:
        name = r.get("display_name", "").strip()
        url = r.get("source_url", "").strip()
        raw_st = r.get("status", "").strip()

        if not name:
            continue

        if raw_st in ["NEW", "NO UPDATE"]:
            norm_st = "Active"
        elif raw_st == "MAINTENANCE":
            norm_st = "Maintenance"
        elif raw_st == "ERROR":
            norm_st = "Error"
        else:
            norm_st = "Active"

        if name not in channel_status_map:
            ordered_channel_names.append(name)
            channel_status_map[name] = norm_st
            channel_url_map[name] = url
        else:
            if norm_st in ["Error", "Maintenance"]:
                channel_status_map[name] = norm_st

    if not ordered_channel_names:
        return

    payload = [
        {
            "region": region,
            "source_endpoint": name,
            "source_url": channel_url_map.get(name, ""),
            "last_verified_at": now_kst_str,
            "status": channel_status_map.get(name, "Active"),
            "sort_order": idx,
            "updated_at": datetime.now(timezone.utc).isoformat(),
        }
        for idx, name in enumerate(ordered_channel_names, start=1)
    ]

    upsert_url = f"{SUPABASE_URL}/rest/v1/ws_monitoring_channels?on_conflict=region,source_endpoint"
    headers = get_supabase_headers(prefer="resolution=merge-duplicates,return=minimal")
    resp = requests.post(upsert_url, headers=headers, json=payload, timeout=30)
    if not resp.ok:
        raise RuntimeError(f"Failed to upsert ws_monitoring_channels ({resp.status_code}): {resp.text}")

    # 삭제된 엔드포인트 정리 (해당 region 내 현재 목록에 없는 항목만 제거)
    existing_url = f"{SUPABASE_URL}/rest/v1/ws_monitoring_channels?select=id,source_endpoint&region=eq.{region}"
    resp_get = requests.get(existing_url, headers=get_supabase_headers(), timeout=20)
    if resp_get.ok:
        active_set = set(ordered_channel_names)
        stale_ids = [str(row["id"]) for row in resp_get.json() if row.get("source_endpoint") not in active_set]
        if stale_ids:
            del_url = f"{SUPABASE_URL}/rest/v1/ws_monitoring_channels?id=in.({','.join(stale_ids)})"
            requests.delete(del_url, headers=get_supabase_headers(prefer="return=minimal"), timeout=20)

    print(f">> Successfully synced {len(payload)} '{region}' channels to 'ws_monitoring_channels'.", flush=True)


# ==========================================
# 2. Individual Channel Scrapers
# ==========================================

# [1] RMI News
def scrape_rmi_pw(context):
    url = CHANNEL_BASE_URLS["RMI News"]
    page = context.new_page()
    try:
        page.goto(url, wait_until="domcontentloaded", timeout=30000)
        page.wait_for_timeout(1000)

        is_maint, _ = check_site_maintenance_pw(page, url)
        if is_maint:
            channel_name = "RMI News"
            return [{
                "channel": channel_name,
                "target_name": channel_name,
                "date": "-",
                "title": "Site Maintenance (Temporarily Unavailable - 점검 중 모니터링 불가)",
                "key": generate_unique_key(channel_name, "-", "Maintenance"),
                "url": page.url,
                "source_url": url,
                "is_maintenance": True,
            }]

        soup = BeautifulSoup(page.content(), "html.parser")
        base_tag = soup.find("base", href=True)
        base_url = urljoin(url, base_tag["href"]) if base_tag else url
        items = soup.select("div.newsItem, .newsList .row")
        results = []
        for item in items[:MAX_SCAN_COUNT]:
            a_tag = item.select_one("h3 a, a")
            if not a_tag:
                continue
            title_str = a_tag.get_text(strip=True)
            link_url = urljoin(base_url, a_tag.get("href", ""))

            date_elem = item.select_one("p.date, .date")
            date_str = date_elem.get_text(strip=True) if date_elem else "N/A"

            channel_name = "RMI News"
            results.append({
                "channel": channel_name,
                "target_name": channel_name,
                "date": date_str,
                "title": title_str,
                "key": generate_unique_key(channel_name, date_str, title_str),
                "url": link_url,
                "source_url": url,
            })
        return results
    finally:
        page.close()


# [1-1] RMI Reporting Templates (CMRT / EMRT / AMRT)
def scrape_rmi_template(channel_name: str, template_code: str):
    url = CHANNEL_BASE_URLS[channel_name]
    resp = requests.get(
        url,
        headers=HTTP_HEADERS,
        cookies={"rmiViewAgree": "true"},
        timeout=25,
    )
    resp.raise_for_status()

    if is_maintenance_content(resp.text):
        return [{
            "channel": channel_name,
            "target_name": channel_name,
            "date": "-",
            "title": "Site Maintenance (Temporarily Unavailable - 점검 중 모니터링 불가)",
            "key": generate_unique_key(channel_name, "-", "Maintenance"),
            "url": url,
            "source_url": url,
            "is_maintenance": True,
        }]

    soup = BeautifulSoup(resp.text, "html.parser")
    for tag in soup(["script", "style", "noscript"]):
        tag.decompose()
    text = re.sub(r"\s+", " ", soup.get_text(" ", strip=True))

    code_re = re.escape(template_code)

    ver_match = re.search(
        rf"latest\s+version\s+of\s+the\s+{code_re}\s*\(\s*version\s+([0-9]+(?:\.[0-9]+)+)\s*\)",
        text,
        re.IGNORECASE,
    )
    if not ver_match:
        ver_match = re.search(
            rf"changes\s+you\s+will\s+see\s+in\s+{code_re}\s+v\.?\s*([0-9]+(?:\.[0-9]+)+)",
            text,
            re.IGNORECASE,
        )
    latest_ver = ver_match.group(1) if ver_match else ""

    if latest_ver:
        date_match = re.search(
            rf"{code_re}\s+v\.?\s*{re.escape(latest_ver)}\s*\(\s*released\s+([^)]+?)\s*\)",
            text,
            re.IGNORECASE,
        )
    else:
        date_match = None
    if not date_match:
        date_match = re.search(
            rf"{code_re}\s+v\.?\s*[0-9]+(?:\.[0-9]+)+\s*\(\s*released\s+([^)]+?)\s*\)",
            text,
            re.IGNORECASE,
        )
    date_str = date_match.group(1).strip() if date_match else "N/A"

    unbranded_match = re.search(
        rf"{code_re}\s+v\.?\s*([0-9]+(?:\.[0-9]+)+)\s+is\s+an\s+unbranded\s+version",
        text,
        re.IGNORECASE,
    )
    unbranded_ver = unbranded_match.group(1) if unbranded_match else ""

    if not latest_ver:
        raise RuntimeError(f"Could not parse latest {template_code} version from {url}")

    if unbranded_ver:
        title_str = f"{template_code} v. {latest_ver} (Unbranded: v. {unbranded_ver})"
    else:
        title_str = f"{template_code} v. {latest_ver}"

    return [{
        "channel": channel_name,
        "target_name": channel_name,
        "date": date_str,
        "title": title_str,
        "key": generate_unique_key(channel_name, date_str, title_str),
        "url": url,
        "source_url": url,
    }]


# [2] IMDS News
def scrape_imds_news(page):
    url = CHANNEL_BASE_URLS["IMDS News"]
    page.goto(url, wait_until="domcontentloaded", timeout=30000)
    page.wait_for_timeout(1000)

    is_maint, _ = check_site_maintenance_pw(page, url)
    if is_maint:
        channel_name = "IMDS News"
        return [{
            "channel": channel_name,
            "target_name": channel_name,
            "date": "-",
            "title": "Site Maintenance (Temporarily Unavailable - 점검 중 모니터링 불가)",
            "key": generate_unique_key(channel_name, "-", "Maintenance"),
            "url": page.url,
            "source_url": url,
            "is_maintenance": True,
        }]

    soup = BeautifulSoup(page.content(), "html.parser")
    results = []

    for h3 in soup.find_all("h3"):
        txt = h3.get_text(strip=True)
        if re.search(r"\d{2}-[A-Za-z]{3}-\d{4}", txt):
            target_date = txt
            p = h3.find_next_sibling("p")
            target_title = p.get_text(" ", strip=True) if p else "IMDS News Update"
            channel_name = "IMDS News"
            results.append({
                "channel": channel_name,
                "target_name": channel_name,
                "date": target_date,
                "title": target_title,
                "key": generate_unique_key(channel_name, target_date, target_title),
                "url": url,
                "source_url": url,
            })
            if len(results) >= MAX_SCAN_COUNT:
                break

    return results


# [3] IMDS News (Services)
def scrape_imds_services_news(page):
    url = CHANNEL_BASE_URLS["IMDS News (Services)"]
    page.goto(url, wait_until="domcontentloaded", timeout=30000)
    page.wait_for_timeout(1000)

    is_maint, _ = check_site_maintenance_pw(page, url)
    if is_maint:
        channel_name = "IMDS News (Services)"
        return [{
            "channel": channel_name,
            "target_name": channel_name,
            "date": "-",
            "title": "Site Maintenance (Temporarily Unavailable - 점검 중 모니터링 불가)",
            "key": generate_unique_key(channel_name, "-", "Maintenance"),
            "url": page.url,
            "source_url": url,
            "is_maintenance": True,
        }]

    soup = BeautifulSoup(page.content(), "html.parser")
    results = []

    for h3 in soup.find_all(["h3", "h2", "h4"]):
        txt = h3.get_text(strip=True)
        if re.search(r"\d{2}-[A-Za-z]{3}-\d{4}|[A-Za-z]+\s+\d{1,2},\s+\d{4}", txt):
            target_date = txt
            p = h3.find_next_sibling("p")
            target_title = p.get_text(" ", strip=True) if p else "IMDS Services News"
            channel_name = "IMDS News (Services)"
            results.append({
                "channel": channel_name,
                "target_name": channel_name,
                "date": target_date,
                "title": target_title,
                "key": generate_unique_key(channel_name, target_date, target_title),
                "url": url,
                "source_url": url,
            })
            if len(results) >= MAX_SCAN_COUNT:
                break

    return results


# [4] IMDS Release Notes(Next)
def scrape_imds_release_notes(page):
    url = CHANNEL_BASE_URLS["IMDS Release Notes(Next)"]
    page.goto(url, wait_until="domcontentloaded", timeout=30000)
    page.wait_for_timeout(1000)

    is_maint, _ = check_site_maintenance_pw(page, url)
    if is_maint:
        channel_name = "IMDS Release Notes(Next)"
        return [{
            "channel": channel_name,
            "target_name": channel_name,
            "date": "-",
            "title": "Site Maintenance (Temporarily Unavailable - 점검 중 모니터링 불가)",
            "key": generate_unique_key(channel_name, "-", "Maintenance"),
            "url": page.url,
            "source_url": url,
            "is_maintenance": True,
        }]

    results = []
    links = page.locator("a:has-text('Changes Release')").all()
    if not links:
        links = page.locator(".journal-content-article a, .portlet-body a").all()

    for link in links[:MAX_SCAN_COUNT]:
        text = link.inner_text().strip()
        if not text:
            continue
        href = urljoin(url, link.get_attribute("href") or url)
        date_match = re.search(r"\((\d{1,2}-[A-Za-z]{3}-[0-9]{4})\)", text)
        date_str = date_match.group(1) if date_match else "N/A"

        channel_name = "IMDS Release Notes(Next)"
        results.append({
            "channel": channel_name,
            "target_name": channel_name,
            "date": date_str,
            "title": text,
            "key": generate_unique_key(channel_name, date_str, text),
            "url": href,
            "source_url": url,
        })
        if len(results) >= MAX_SCAN_COUNT:
            break

    return results


# [5] IMDS Professional Blog
def scrape_imds_pro():
    url = CHANNEL_BASE_URLS["IMDS Professional Blog"]
    resp = requests.get(url, headers=HTTP_HEADERS, timeout=25)
    resp.raise_for_status()

    channel_name = "IMDS Professional Blog"
    if is_maintenance_content(resp.text):
        return [{
            "channel": channel_name,
            "target_name": channel_name,
            "date": "-",
            "title": "Site Maintenance (Temporarily Unavailable - 점검 중 모니터링 불가)",
            "key": generate_unique_key(channel_name, "-", "Maintenance"),
            "url": url,
            "source_url": url,
            "is_maintenance": True,
        }]

    soup = BeautifulSoup(resp.text, "html.parser")
    cards = soup.select(".card, article, .post-preview, .blog-post")
    results = []
    for card in cards[:MAX_SCAN_COUNT]:
        title_elem = card.select_one("h2, h3, h4")
        title_str = title_elem.get_text(strip=True) if title_elem else ""

        read_more = card.find("a", string=lambda t: t and "READ MORE" in t.upper())
        link_url = (
            urljoin(url, read_more.get("href"))
            if read_more
            else urljoin(url, card.find("a").get("href", ""))
        )

        if not title_str and link_url:
            slug = [s for s in link_url.strip("/").split("/") if s][-1]
            title_str = slug.replace("-", " ").title()

        card_text = card.get_text(" ", strip=True)
        date_match = re.search(r"\d{1,2}\.\s+[A-Za-z]+\s+\d{4}|\d{1,2}\s+[A-Za-z]+\s+\d{4}", card_text)
        date_str = date_match.group(0) if date_match else "N/A"

        if title_str:
            results.append({
                "channel": channel_name,
                "target_name": channel_name,
                "date": date_str,
                "title": title_str,
                "key": generate_unique_key(channel_name, date_str, title_str),
                "url": link_url,
                "source_url": url,
            })
    return results


# [6] Assent Content Hub
def scrape_assent():
    url = CHANNEL_BASE_URLS["Assent Content Hub"]
    resp = requests.get(url, headers=HTTP_HEADERS, timeout=25)
    resp.raise_for_status()

    channel_name = "Assent Content Hub"
    if is_maintenance_content(resp.text):
        return [{
            "channel": channel_name,
            "target_name": channel_name,
            "date": "-",
            "title": "Site Maintenance (Temporarily Unavailable - 점검 중 모니터링 불가)",
            "key": generate_unique_key(channel_name, "-", "Maintenance"),
            "url": url,
            "source_url": url,
            "is_maintenance": True,
        }]

    soup = BeautifulSoup(resp.text, "html.parser")
    cards = soup.select("div.post-card, div[data-post-id]")
    results = []
    for card in cards[:MAX_SCAN_COUNT]:
        h6 = card.select_one("h6.h6, h6, .desc-content h6")
        title_str = h6.get_text(strip=True) if h6 else (
            card.select_one("p").get_text(strip=True) if card.select_one("p") else "")
        a_elem = card.find("a", href=True)
        link_url = urljoin(url, a_elem["href"]) if a_elem else url

        if title_str:
            date_str = "N/A"
            results.append({
                "channel": channel_name,
                "target_name": channel_name,
                "date": date_str,
                "title": title_str,
                "key": generate_unique_key(channel_name, date_str, title_str),
                "url": link_url,
                "source_url": url,
            })
    return results


# [7] Assent Blog (The Latest)
def scrape_assent_blog():
    channel_name = "Assent Blog"
    url = CHANNEL_BASE_URLS[channel_name]
    resp = requests.get(url, headers=HTTP_HEADERS, timeout=25)
    resp.raise_for_status()

    if is_maintenance_content(resp.text):
        return [{
            "channel": channel_name,
            "target_name": channel_name,
            "date": "-",
            "title": "Site Maintenance (Temporarily Unavailable - 점검 중 모니터링 불가)",
            "key": generate_unique_key(channel_name, "-", "Maintenance"),
            "url": url,
            "source_url": url,
            "is_maintenance": True,
        }]

    soup = BeautifulSoup(resp.text, "html.parser")
    cards = soup.select("section.listing-block div.blog-wrap div.post-card, div.blog-wrap div.post-card, div.post-card")
    results = []
    for card in cards[:MAX_SCAN_COUNT]:
        a_elem = card.select_one("h6 a, div.desc-content h6 a, h6.h6 a")
        if not a_elem:
            a_elem = card.find("a", href=True)

        if not a_elem:
            continue

        title_str = a_elem.get_text(strip=True)
        link_url = urljoin(url, a_elem.get("href", ""))

        if not title_str:
            continue

        date_str = "-"
        results.append({
            "channel": channel_name,
            "target_name": channel_name,
            "date": date_str,
            "title": title_str,
            "key": generate_unique_key(channel_name, date_str, title_str),
            "url": link_url,
            "source_url": url,
        })
    return results


# [8] CDX News
def scrape_cdx():
    url = CHANNEL_BASE_URLS["CDX News"]
    resp = requests.get(url, headers=HTTP_HEADERS, timeout=25)
    resp.raise_for_status()

    channel_name = "CDX News"
    if is_maintenance_content(resp.text):
        return [{
            "channel": channel_name,
            "target_name": channel_name,
            "date": "-",
            "title": "Site Maintenance (Temporarily Unavailable - 점검 중 모니터링 불가)",
            "key": generate_unique_key(channel_name, "-", "Maintenance"),
            "url": url,
            "source_url": url,
            "is_maintenance": True,
        }]

    soup = BeautifulSoup(resp.text, "html.parser")
    results = []
    for card in soup.find_all(["div", "article", "section"]):
        txt = card.get_text(" ", strip=True)
        if "Read the News" in txt and len(txt) > 30:
            read_link = card.find("a", href=True, string=lambda t: t and "Read the News" in t) or card.find("a", href=True)
            link_url = urljoin(url, read_link["href"]) if read_link else url

            date_elem = card.select_one("div[data-lfr-editable-id='element-date'], .component-date")
            if date_elem:
                date_str = date_elem.get_text(strip=True)
            else:
                date_match = re.search(r"[A-Za-z]+\s+\d{1,2},\s+\d{4}", txt)
                date_str = date_match.group(0) if date_match else "N/A"

            title_elem = card.select_one("h4.component-heading, h4[data-lfr-editable-id='element-text']")
            if not title_elem:
                for h in card.find_all(["h4", "h3"]):
                    h_txt = h.get_text(strip=True)
                    if "Latest Compliance" not in h_txt and len(h_txt) > 5:
                        title_elem = h
                        break

            title_str = title_elem.get_text(strip=True) if title_elem else ""
            if not title_str or "Latest Compliance" in title_str:
                parts = [
                    p.strip() for p in txt.split("  ")
                    if len(p.strip()) > 15 and not any(k in p for k in ["Read the News", "Latest Compliance", "Filter News", date_str])
                ]
                title_str = parts[0] if parts else "CDX Regulatory Update"

            results.append({
                "channel": channel_name,
                "target_name": channel_name,
                "date": date_str,
                "title": title_str,
                "key": generate_unique_key(channel_name, date_str, title_str),
                "url": link_url,
                "source_url": url,
            })
            if len(results) >= MAX_SCAN_COUNT:
                break
    return results


# [9] CDX Updates
def scrape_cdx_updates():
    url = CHANNEL_BASE_URLS["CDX Updates"]
    resp = requests.get(url, headers=HTTP_HEADERS, timeout=25)
    resp.raise_for_status()

    channel_name = "CDX Updates"
    if is_maintenance_content(resp.text):
        return [{
            "channel": channel_name,
            "target_name": channel_name,
            "date": "-",
            "title": "Site Maintenance (Temporarily Unavailable - 점검 중 모니터링 불가)",
            "key": generate_unique_key(channel_name, "-", "Maintenance"),
            "url": url,
            "source_url": url,
            "is_maintenance": True,
        }]

    soup = BeautifulSoup(resp.text, "html.parser")
    results = []
    for card in soup.find_all(["div", "article", "section"]):
        txt = card.get_text(" ", strip=True)
        if "Read the Update" in txt and len(txt) > 30:
            date_elem = card.select_one("div[data-lfr-editable-id='element-date']")
            if date_elem:
                date_str = date_elem.get_text(strip=True)
            else:
                m = re.search(r"[A-Za-z]+\s+\d{1,2},\s+\d{4}", txt)
                date_str = m.group(0) if m else "N/A"

            title_elem = card.select_one("h4[data-lfr-editable-id='element-text'], .component-heading, h4, h3")
            title_str = title_elem.get_text(strip=True) if title_elem else "CDX Platform Update"

            read_link = card.find("a", href=True, string=lambda t: t and "Read the Update" in t) or card.find("a", href=True)
            link_url = urljoin(url, read_link["href"]) if read_link else url

            results.append({
                "channel": channel_name,
                "target_name": channel_name,
                "date": date_str,
                "title": title_str,
                "key": generate_unique_key(channel_name, date_str, title_str),
                "url": link_url,
                "source_url": url,
            })
            if len(results) >= MAX_SCAN_COUNT:
                break
    return results


# [10] CDX Events
def scrape_cdx_events():
    url = CHANNEL_BASE_URLS["CDX Events"]
    resp = requests.get(url, headers=HTTP_HEADERS, timeout=25)
    resp.raise_for_status()

    channel_name = "CDX Events"
    if is_maintenance_content(resp.text):
        return [{
            "channel": channel_name,
            "target_name": channel_name,
            "date": "-",
            "title": "Site Maintenance (Temporarily Unavailable - 점검 중 모니터링 불가)",
            "key": generate_unique_key(channel_name, "-", "Maintenance"),
            "url": url,
            "source_url": url,
            "is_maintenance": True,
        }]

    soup = BeautifulSoup(resp.text, "html.parser")
    cards = soup.select("div.card.d-md-flex, div.card, div.component-card")
    results = []
    for card in cards[:MAX_SCAN_COUNT]:
        topline_elem = card.select_one("span.topline, div.topline-wrapper")
        topline_txt = topline_elem.get_text(" ", strip=True) if topline_elem else ""
        date_match = re.search(r"[A-Za-z]+\s+\d{1,2},\s+\d{4}", topline_txt)
        date_str = date_match.group(0) if date_match else "N/A"

        title_elem = card.select_one("h2.h3, h2, h3")
        title_str = title_elem.get_text(strip=True) if title_elem else "CDX Compliance Event"

        link_elem = card.select_one("a.link-button, a.btn, a[href]")
        link_url = urljoin(url, link_elem["href"]) if link_elem else url

        results.append({
            "channel": channel_name,
            "target_name": channel_name,
            "date": date_str,
            "title": title_str,
            "key": generate_unique_key(channel_name, date_str, title_str),
            "url": link_url,
            "source_url": url,
        })
    return results


# [12] ECHA News
def scrape_echa(page):
    url = CHANNEL_BASE_URLS["ECHA News"]
    page.goto(url, wait_until="domcontentloaded", timeout=35000)

    try:
        cookie_btn = page.locator("button:has-text('Accept'), button:has-text('agree'), a:has-text('Accept')").first
        if cookie_btn.is_visible(timeout=2000):
            cookie_btn.click()
            page.wait_for_timeout(500)
    except Exception:
        pass

    is_maint, _ = check_site_maintenance_pw(page, url)
    if is_maint:
        channel_name = "ECHA News"
        return [{
            "channel": channel_name,
            "target_name": channel_name,
            "date": "-",
            "title": "Site Maintenance (Temporarily Unavailable - 점검 중 모니터링 불가)",
            "key": generate_unique_key(channel_name, "-", "Maintenance"),
            "url": page.url,
            "source_url": url,
            "is_maintenance": True,
        }]

    page.wait_for_selector(".HomeNews, .NewsLevelA, dd.NewsDate", timeout=15000)
    soup = BeautifulSoup(page.content(), "html.parser")
    results = []

    dt_elements = soup.select(".HomeNews dt, .NewsLevelA dt, dt")
    for dt in dt_elements:
        a_tag = dt.find("a", href=True)
        if not a_tag:
            continue

        raw_title = a_tag.get_text(strip=True)
        title_str = re.sub(r"\s+", " ", raw_title).strip()
        link_url = urljoin(url, a_tag["href"])

        dd = dt.find_next_sibling("dd")
        raw_dd_text = dd.get_text(" ", strip=True) if dd else ""
        m_date = re.search(r"(\d{2}/\d{2}/\d{4})", raw_dd_text)
        date_str = m_date.group(1) if m_date else "N/A"

        channel_name = "ECHA News"
        results.append({
            "channel": channel_name,
            "target_name": channel_name,
            "date": date_str,
            "title": title_str,
            "key": generate_unique_key(channel_name, date_str, title_str),
            "url": link_url,
            "source_url": url,
        })
        if len(results) >= MAX_SCAN_COUNT:
            break

    return results


# [13] COMPASS
def scrape_compass():
    api_url = "https://www.compass.or.kr/news/newsList"
    params = {
        "receiveCnt": 0,
        "requestCnt": MAX_SCAN_COUNT,
        "orderName": "SEQ",
        "orderDir": "DESC",
    }

    last_err = None
    for attempt in range(2):
        try:
            resp = requests.get(api_url, params=params, headers=HTTP_HEADERS, timeout=30)
            resp.raise_for_status()
            data = resp.json()
            break
        except Exception as e:
            last_err = e
            time.sleep(2)
    else:
        raise last_err

    item_list = data.get("list", [])
    results = []
    base_channel_url = CHANNEL_BASE_URLS["COMPASS News"]
    for item in item_list[:MAX_SCAN_COUNT]:
        title_str = item.get("newTitle", "").strip()
        new_seq = str(item.get("newSeq", ""))
        date_str = str(item.get("newRegdt", "N/A")).strip()

        encoded_seq = base64.b64encode(new_seq.encode("utf-8")).decode("utf-8")
        link_url = f"https://www.compass.or.kr/news/view?newSeq={encoded_seq}"

        channel_name = "COMPASS News"
        results.append({
            "channel": channel_name,
            "target_name": channel_name,
            "date": date_str,
            "title": title_str,
            "key": generate_unique_key(channel_name, date_str, title_str),
            "url": link_url,
            "source_url": base_channel_url,
        })
    return results


# [14] EUR-Lex
def scrape_eurlex(page, errors_list):
    channel_name = "EUR-Lex"
    target_configs = [
        {"name": "EUR-Lex: ELV(2000/53)", "url": "https://eur-lex.europa.eu/legal-content/EN/ALL/?uri=CELEX:32000L0053"},
        {"name": "EUR-Lex: ELVR(2026/1738)", "url": "https://eur-lex.europa.eu/legal-content/EN/ALL/?uri=OJ:L_202601738"},
        {"name": "EUR-Lex: RoHS(2011/65)", "url": "https://eur-lex.europa.eu/legal-content/EN/ALL/?uri=CELEX:32011L0065"},
        {"name": "EUR-Lex: REACH(1907/2006)", "url": "https://eur-lex.europa.eu/legal-content/EN/ALL/?uri=CELEX:32006R1907"},
        {"name": "EUR-Lex: POPs(2019/1021)", "url": "https://eur-lex.europa.eu/legal-content/EN/ALL/?uri=CELEX:32019R1021"},
        {"name": "EUR-Lex: EUBR(2023/1542)", "url": "https://eur-lex.europa.eu/legal-content/EN/ALL/?uri=CELEX:32023R1542"},
        {"name": "EUR-Lex: EUDR(2023/1115)", "url": "https://eur-lex.europa.eu/legal-content/EN/ALL/?uri=CELEX:32023R1115"},
        {"name": "EUR-Lex: ESPR(2024/1781)", "url": "https://eur-lex.europa.eu/legal-content/EN/ALL/?uri=CELEX:32024R1781"},
        {"name": "EUR-Lex: PPWR(2025/40)", "url": "https://eur-lex.europa.eu/legal-content/EN/ALL/?uri=CELEX:32025R0040"},
    ]

    results = []
    base_url = "https://eur-lex.europa.eu"

    for cfg in target_configs:
        target_url = cfg["url"]
        try:
            page.goto(target_url, wait_until="domcontentloaded", timeout=35000)
            page.wait_for_timeout(2000)

            is_maint, _ = check_site_maintenance_pw(page, target_url)
            if is_maint:
                results.append({
                    "channel": channel_name,
                    "target_name": cfg["name"],
                    "date": "-",
                    "title": "Site Maintenance (Temporarily Unavailable - 점검 중 모니터링 불가)",
                    "key": generate_unique_key(channel_name, "-", f"{cfg['name']}_Maint"),
                    "url": page.url,
                    "source_url": target_url,
                    "is_maintenance": True,
                })
                continue

            soup = BeautifulSoup(page.content(), "html.parser")
            candidate_rows = []

            target_dt = soup.find(
                lambda tag: tag.name == "dt"
                and "tables" in tag.get("class", [])
                and "modified by" in tag.get_text(strip=True).lower()
            )

            if target_dt:
                target_dd = target_dt.find_next_sibling("dd")
                if target_dd:
                    target_table = target_dd.select_one("table#relatedDocsTb, table.dataTable")
                    if target_table:
                        for r in target_table.select("tbody tr"):
                            a_tooltip = r.select_one("a.EurlexTooltip[data-celex], a[data-celex]")
                            if a_tooltip:
                                candidate_rows.append(r)

            if candidate_rows:
                target_tr = candidate_rows[-1]
                a_elem = target_tr.select_one("a.EurlexTooltip[data-celex], a[data-celex]")
                act_celex = a_elem.get("data-celex") or a_elem.get_text(strip=True)
                act_href = a_elem.get("href", "")
                link_url = urljoin(base_url, act_href) if act_href else target_url

                row_cells = [td.get_text(strip=True) for td in target_tr.find_all("td") if td.get_text(strip=True)]
                relation_desc = row_cells[1] if len(row_cells) > 1 and row_cells[1] != act_celex else (
                    row_cells[0] if row_cells else "Amending Act"
                )
                title_str = f"{act_celex} ({relation_desc})"

                date_str = "미검출"
                try:
                    page.goto(link_url, wait_until="domcontentloaded", timeout=30000)
                    page.wait_for_timeout(1500)
                    detail_soup = BeautifulSoup(page.content(), "html.parser")
                    oj_date_elem = detail_soup.select_one("p.oj-hd-date")
                    if oj_date_elem:
                        date_str = parse_oj_date(oj_date_elem.get_text(strip=True))
                except Exception as nav_err:
                    print(f"!! [EUR-Lex] Detail page navigation failed ({link_url}): {str(nav_err)}", flush=True)

                if is_maintenance_content(title_str):
                    results.append({
                        "channel": channel_name,
                        "target_name": cfg["name"],
                        "date": "-",
                        "title": "Site Maintenance (Temporarily Unavailable - 점검 중 모니터링 불가)",
                        "key": generate_unique_key(cfg["name"], "-", f"{cfg['name']}_Maint"),
                        "url": page.url,
                        "source_url": target_url,
                        "is_maintenance": True,
                    })
                else:
                    results.append({
                        "channel": channel_name,
                        "target_name": cfg["name"],
                        "date": date_str,
                        "title": title_str,
                        "key": generate_unique_key(cfg["name"], date_str, title_str),
                        "url": link_url,
                        "source_url": target_url,
                    })

            else:
                date_str = "미검출"
                oj_date_elem = soup.select_one("p.oj-hd-date")
                if oj_date_elem:
                    date_str = parse_oj_date(oj_date_elem.get_text(strip=True))

                title_elem = soup.select_one("p#title, p.oj-doc-ti, div.tabContent h1, h1")
                if title_elem and title_elem.get_text(strip=True):
                    raw_title = title_elem.get_text(" ", strip=True)
                    title_str = re.sub(r"\s+", " ", raw_title)[:120].strip()
                else:
                    title_str = cfg["name"].replace("EUR-Lex: ", "") + " Official Journal Publication"

                if is_maintenance_content(title_str) or title_str.lower() in ["javascript is disabled", "official_journal"]:
                    results.append({
                        "channel": channel_name,
                        "target_name": cfg["name"],
                        "date": "-",
                        "title": "Site Maintenance (Temporarily Unavailable - 점검 중 모니터링 불가)",
                        "key": generate_unique_key(cfg["name"], "-", f"{cfg['name']}_Maint"),
                        "url": page.url,
                        "source_url": target_url,
                        "is_maintenance": True,
                    })
                else:
                    results.append({
                        "channel": channel_name,
                        "target_name": cfg["name"],
                        "date": date_str,
                        "title": title_str,
                        "key": generate_unique_key(cfg["name"], date_str, title_str),
                        "url": target_url,
                        "source_url": target_url,
                    })

        except Exception as item_err:
            err_msg = str(item_err)
            print(f"!! [EUR-Lex] Error scanning {cfg['name']}: {err_msg}", flush=True)
            errors_list.append({"channel": cfg["name"], "error": err_msg})
            results.append({
                "channel": channel_name,
                "target_name": cfg["name"],
                "date": "-",
                "title": "Scan Failed (See diagnostic below)",
                "key": generate_unique_key(channel_name, "-", cfg["name"]),
                "url": target_url,
                "source_url": target_url,
                "has_error": True,
            })

    return results


# [15] EU CAHRA (Direct API Call)
def scrape_eu_cahra():
    channel_name = "EU CAHRA"
    web_url = CHANNEL_BASE_URLS[channel_name]
    api_url = "https://cahra-api.cahraslist.net/api/v1/cahras"

    cahra_headers = {
        **HTTP_HEADERS,
        "Accept": "application/json, text/plain, */*",
        "Origin": "https://www.cahraslist.net",
        "Referer": "https://www.cahraslist.net/",
        "Sec-Fetch-Dest": "empty",
        "Sec-Fetch-Mode": "cors",
        "Sec-Fetch-Site": "same-site",
    }

    resp = requests.get(api_url, headers=cahra_headers, timeout=25)
    resp.raise_for_status()

    if is_maintenance_content(resp.text):
        return [{
            "channel": channel_name,
            "target_name": channel_name,
            "date": "-",
            "title": "Site Maintenance (Temporarily Unavailable - 점검 중 모니터링 불가)",
            "key": generate_unique_key(channel_name, "-", "Maintenance"),
            "url": web_url,
            "source_url": web_url,
            "is_maintenance": True,
        }]

    month_map = {
        "january": 1, "february": 2, "march": 3, "april": 4,
        "may": 5, "june": 6, "july": 7, "august": 8,
        "september": 9, "october": 10, "november": 11, "december": 12,
    }
    month_names = {v: k.capitalize() for k, v in month_map.items()}
    month_abbr = {
        1: "Jan", 2: "Feb", 3: "Mar", 4: "Apr",
        5: "May", 6: "Jun", 7: "Jul", 8: "Aug",
        9: "Sep", 10: "Oct", 11: "Nov", 12: "Dec",
    }
    month_year_re = re.compile(
        r"\b(January|February|March|April|May|June|July|August|September|October|November|December)"
        r"(?:\s+\d{1,2}\s*,\s*(\d{4})|\s+(\d{4})|\s+(\d{2})(?!\s*,?\s*\d{4}))\b",
        re.IGNORECASE,
    )

    def normalize_year(year_str: str) -> int:
        y = int(year_str)
        return (2000 + y) if len(year_str) == 2 else y

    def extract_ym_from_text(text: str):
        found = []
        for m_name, y_mdy, y_4, y_2 in month_year_re.findall(text):
            y_str = y_mdy or y_4 or y_2
            m_num = month_map.get(m_name.lower(), 0)
            if m_num and y_str:
                found.append((normalize_year(y_str), m_num))
        return found

    title_ym_candidates = []
    updated_ymd_candidates = []
    created_ymd_candidates = []

    try:
        payload = resp.json()
        groups = payload if isinstance(payload, list) else [payload]
        for grp in groups:
            if not isinstance(grp, dict):
                continue
            for rep in grp.get("reports", []) or []:
                if not isinstance(rep, dict):
                    continue
                rep_title = str(rep.get("title") or "")
                title_ym_candidates.extend(extract_ym_from_text(rep_title))

                for ts_key, bucket in (("updated_at", updated_ymd_candidates), ("created_at", created_ymd_candidates)):
                    ts_obj = rep.get(ts_key)
                    ts_val = ts_obj.get("$date", "") if isinstance(ts_obj, dict) else str(ts_obj or "")
                    m_iso = re.search(r"\b(\d{4})-(\d{2})-(\d{2})\b", ts_val)
                    if m_iso:
                        y_num, m_num, d_num = int(m_iso.group(1)), int(m_iso.group(2)), int(m_iso.group(3))
                        if 1 <= m_num <= 12 and 1 <= d_num <= 31:
                            bucket.append((y_num, m_num, d_num))
    except Exception:
        pass

    latest_ymd = max(updated_ymd_candidates) if updated_ymd_candidates else (
        max(created_ymd_candidates) if created_ymd_candidates else None
    )

    quarter_label = "N/A"
    if title_ym_candidates:
        latest_y, latest_m = max(title_ym_candidates)
        quarter_label = f"{month_names[latest_m]} {latest_y}"
    elif latest_ymd:
        quarter_label = f"{month_names[latest_ymd[1]]} {latest_ymd[0]}"
    else:
        raw_matches = extract_ym_from_text(resp.text)
        if raw_matches:
            latest_y, latest_m = max(raw_matches)
            quarter_label = f"{month_names[latest_m]} {latest_y}"

    if latest_ymd:
        date_str = f"{month_abbr[latest_ymd[1]]} {latest_ymd[2]:02d}, {latest_ymd[0]}"
    else:
        date_str = quarter_label

    title_str = f"Latest CAHRA Reports ({quarter_label})" if quarter_label != "N/A" else "Latest CAHRA Reports"

    return [{
        "channel": channel_name,
        "target_name": channel_name,
        "date": date_str,
        "title": title_str,
        "key": generate_unique_key(channel_name, date_str, title_str),
        "url": web_url,
        "source_url": web_url,
    }]


# [16] ECHACHEM
def scrape_echachem_api(errors_list):
    channel_name = "ECHACHEM"
    results = []

    configs = [
        {
            "name": "ECHACHEM: REACH SVHC (Proposed)",
            "api_url": "https://chem.echa.europa.eu/api-activity-list/v1/svhcIdentification",
            "web_url": "https://chem.echa.europa.eu/activity-lists/svhcIdentification",
            "type": "activity",
        },
        {
            "name": "ECHACHEM: REACH XIV (Proposed)",
            "api_url": "https://chem.echa.europa.eu/api-activity-list/v1/authorisationProcess",
            "web_url": "https://chem.echa.europa.eu/activity-lists/authorisationProcess",
            "type": "activity",
        },
        {
            "name": "ECHACHEM: REACH XVII (Proposed)",
            "api_url": "https://chem.echa.europa.eu/api-activity-list/v1/restrictionProcess",
            "web_url": "https://chem.echa.europa.eu/activity-lists/restrictionProcess",
            "type": "activity",
        },
        {
            "name": "ECHACHEM: POPs (Proposed)",
            "api_url": "https://chem.echa.europa.eu/api-activity-list/v1/popsProcess",
            "web_url": "https://chem.echa.europa.eu/activity-lists/popsProcess",
            "type": "activity",
        },
        {
            "name": "ECHACHEM: REACH SVHC",
            "api_url": "https://chem.echa.europa.eu/api-obligation-list/v1/candidateList",
            "web_url": "https://chem.echa.europa.eu/obligation-lists/candidateList",
            "type": "obligation",
            "date_key": "dateOfInclusion",
        },
        {
            "name": "ECHACHEM: REACH Annex XIV",
            "api_url": "https://chem.echa.europa.eu/api-obligation-list/v1/authorisationList",
            "web_url": "https://chem.echa.europa.eu/obligation-lists/authorisationList",
            "type": "obligation",
            "sort_by_entry_desc": True,
            "date_key": "latestApplicationDate",
        },
        {
            "name": "ECHACHEM: REACH Annex XVII",
            "api_url": "https://chem.echa.europa.eu/api-obligation-list/v1/restrictionList",
            "web_url": "https://chem.echa.europa.eu/obligation-lists/restrictionList",
            "type": "obligation",
            "sort_by_entry_desc": True,
            "date_key": "entryNumber",
        },
        {
            "name": "ECHACHEM: POPs",
            "api_url": "https://chem.echa.europa.eu/api-obligation-list/v1/popsList",
            "web_url": "https://chem.echa.europa.eu/obligation-lists/popsList",
            "type": "obligation",
            "date_key": "dateOfInclusion",
        },
    ]

    for cfg in configs:
        try:
            params = {"pageIndex": 1, "pageSize": 100, "showMembers": "false"}
            resp = requests.get(cfg["api_url"], params=params, headers=HTTP_HEADERS, timeout=20)

            if resp.status_code in [502, 503] or is_maintenance_content(resp.text):
                results.append({
                    "channel": channel_name,
                    "target_name": cfg["name"],
                    "date": "-",
                    "title": "Site Maintenance (Temporarily Unavailable - 점검 중 모니터링 불가)",
                    "key": generate_unique_key(channel_name, "-", f"{cfg['name']}_Maint"),
                    "url": cfg["web_url"],
                    "source_url": cfg["web_url"],
                    "is_maintenance": True,
                })
                continue

            resp.raise_for_status()
            data = resp.json()

            items = []
            if isinstance(data, list):
                items = data
            elif isinstance(data, dict):
                for k in ["result", "results", "data", "items", "content"]:
                    if k in data and isinstance(data[k], list):
                        items = data[k]
                        break

            if not items:
                err_msg = f"{cfg['name']}: Returned empty list or unmapped structure"
                print(f"!! [ECHACHEM API] {err_msg}", flush=True)
                errors_list.append({"channel": cfg["name"], "error": err_msg})
                results.append({
                    "channel": channel_name,
                    "target_name": cfg["name"],
                    "date": "-",
                    "title": "Scan Failed (See diagnostic below)",
                    "key": generate_unique_key(channel_name, "-", cfg["name"]),
                    "url": cfg["web_url"],
                    "source_url": cfg["web_url"],
                    "has_error": True,
                })
                continue

            if cfg.get("sort_by_entry_desc"):
                def parse_entry_num(x):
                    raw = str(x.get("entryNumber") or x.get("entry") or "0")
                    m = re.search(r"\d+", raw)
                    return int(m.group(0)) if m else 0

                items = sorted(items, key=parse_entry_num, reverse=True)

            for item in items[:MAX_SCAN_COUNT]:
                cas_val = extract_clean_value(item.get("casNumber") or item.get("cas"))
                cas_display = f"[CAS {cas_val}]" if cas_val else "[CAS N/A]"
                sub_name = extract_clean_value(item.get("substanceName") or item.get("name")) or "Unknown Substance"

                if cfg["type"] == "activity":
                    stage_str = extract_clean_value(item.get("currentStage") or item.get("stage")) or "Proposed"
                    date_str = extract_clean_value(item.get("currentStageDate") or item.get("stageDate")) or "N/A"
                    title_str = f"{cas_display} {sub_name} ({stage_str})"
                else:
                    entry_num = extract_clean_value(item.get("entryNumber") or item.get("entry"))
                    if cfg.get("sort_by_entry_desc") or cfg.get("date_key") == "entryNumber":
                        date_str = extract_clean_value(item.get("sunsetDate") or item.get("latestApplicationDate")) or f"Entry {entry_num}"
                        title_str = f"Entry {entry_num} {cas_display}: {sub_name}"
                    else:
                        date_str = extract_clean_value(item.get(cfg.get("date_key", "dateOfInclusion"))) or "N/A"
                        title_str = f"{cas_display} {sub_name}"

                act_id = extract_clean_value(item.get("id") or item.get("activityId"))
                link_url = f"{cfg['web_url']}/{act_id}" if act_id else cfg["web_url"]

                results.append({
                    "channel": channel_name,
                    "target_name": cfg["name"],
                    "date": str(date_str),
                    "title": title_str,
                    "key": generate_unique_key(cfg["name"], str(date_str), title_str),
                    "url": link_url,
                    "source_url": cfg["web_url"],
                })

        except Exception as e:
            err_msg = f"{cfg['name']}: {str(e)}"
            print(f"!! [ECHACHEM API] Error: {err_msg}", flush=True)
            errors_list.append({"channel": cfg["name"], "error": err_msg})
            results.append({
                "channel": channel_name,
                "target_name": cfg["name"],
                "date": "-",
                "title": "Scan Failed (See diagnostic below)",
                "key": generate_unique_key(channel_name, "-", cfg["name"]),
                "url": cfg["web_url"],
                "source_url": cfg["web_url"],
                "has_error": True,
            })

    return results


# ==========================================
# 3. HTML Hybrid Email Notification
# ==========================================
def send_email_report(display_rows, total_new_count, errors):
    if not GMAIL_SENDER or not GMAIL_APP_PASSWORD or not RECIPIENT_EMAIL:
        print("!! Email credentials missing. Skipped email dispatch.", flush=True)
        return

    now_utc = datetime.now(timezone.utc)
    kst_tz = timezone(timedelta(hours=9))
    now_kst = now_utc.astimezone(kst_tz)

    today_str = now_kst.strftime("%Y-%m-%d")
    utc_str = now_utc.strftime("%Y-%m-%d %H:%M:%S UTC")
    kst_str = now_kst.strftime("%Y-%m-%d %H:%M:%S KST")
    execution_time_display = f"{utc_str} ({kst_str})"

    maint_count = sum(1 for r in display_rows if r.get("status") == "MAINTENANCE")
    error_count = len(errors) + sum(1 for r in display_rows if r.get("status") == "ERROR")

    if errors:
        subject = f"Regulatory News Monitoring (Global): Action Required | {total_new_count} New | {len(errors)} Issue(s) ({today_str})"
    else:
        subject = f"Regulatory News Monitoring (Global): {total_new_count} New Update(s) | Verified ({today_str})"

    desktop_rows_html = ""
    for idx, row in enumerate(display_rows, start=1):
        bg_color = "#ffffff" if idx % 2 != 0 else "#f9fafb"

        if row["status"] == "NEW":
            status_text = '<span style="color: #16a34a; font-size: 13px; font-weight: normal;">NEW</span>'
        elif row["status"] == "ERROR":
            status_text = '<span style="color: #dc2626; font-size: 13px; font-weight: normal;">ERROR</span>'
        elif row["status"] == "MAINTENANCE":
            status_text = '<span style="color: #d97706; font-size: 12px; font-weight: normal;">MAINTENANCE</span>'
        else:
            status_text = '<span style="color: #6b7280; font-size: 12px; font-weight: normal;">NO UPDATE</span>'

        if row["link_url"] and row["link_url"] != "#":
            link_btn = f'<a href="{row["link_url"]}" target="_blank" style="display: inline-block; padding: 4px 10px; background-color: #dcfce7; color: #166534; border: 1px solid #86efac; text-decoration: none; border-radius: 4px; font-size: 11px; font-weight: 600;">Link &rarr;</a>'
        else:
            link_btn = '<span style="color: #9ca3af; font-size: 12px;">-</span>'

        desktop_rows_html += f"""
        <tr style="background-color: {bg_color}; border-bottom: 1px solid #e5e7eb;">
            <td style="padding: 10px 8px; text-align: center; font-weight: normal; color: #4b5563; font-size: 13px;">{idx}</td>
            <td style="padding: 10px 8px; text-align: left; font-weight: normal; font-size: 13px; white-space: nowrap;">
                <a href="{row['source_url']}" target="_blank" style="color: #1d4ed8; text-decoration: none; font-weight: normal;">{row['display_name']}</a>
            </td>
            <td style="padding: 10px 8px; text-align: center; white-space: nowrap; font-weight: normal;">{status_text}</td>
            <td style="padding: 10px 8px; text-align: center; color: #4b5563; font-size: 12px; white-space: nowrap;">{row['date']}</td>
            <td style="padding: 10px 10px; color: #1f2937; line-height: 1.4; font-size: 13px; max-width: 320px; overflow: hidden; text-overflow: ellipsis;">{row['title']}</td>
            <td style="padding: 10px 8px; text-align: center; white-space: nowrap;">{link_btn}</td>
        </tr>
        """

    important_items = [r for r in display_rows if r.get("status") in ["NEW", "MAINTENANCE", "ERROR"]]
    mobile_cards_html = ""
    if not important_items and not errors:
        mobile_cards_html = """
        <div style="padding: 20px 14px; text-align: center; background-color: #f8fafc; border-radius: 8px; border: 1px dashed #cbd5e1; margin-bottom: 16px;">
            <div style="font-size: 13px; font-weight: 700; color: #475569; margin-bottom: 3px;">
                ✓ 금일 신규 업데이트 없음
            </div>
            <div style="font-size: 11px; color: #94a3b8;">
                모든 규제 채널이 정상 모니터링 중입니다.
            </div>
        </div>
        """
    else:
        for item in important_items:
            st = item.get("status")
            if st == "NEW":
                badge = '<span style="display: inline-block; background-color: #f0fdf4; color: #166534; border: 1px solid #bbf7d0; padding: 2px 7px; border-radius: 4px; font-size: 11px; font-weight: 700;">NEW</span>'
                card_border = "#16a34a"
            elif st == "MAINTENANCE":
                badge = '<span style="display: inline-block; background-color: #fefce8; color: #854d0e; border: 1px solid #fef08a; padding: 2px 7px; border-radius: 4px; font-size: 11px; font-weight: 700;">점검</span>'
                card_border = "#eab308"
            else:
                badge = '<span style="display: inline-block; background-color: #fef2f2; color: #991b1b; border: 1px solid #fecaca; padding: 2px 7px; border-radius: 4px; font-size: 11px; font-weight: 700;">ERROR</span>'
                card_border = "#dc2626"

            target_link = item.get("link_url") or item.get("source_url")
            link_html = ""
            if target_link and target_link != "#":
                link_html = f"""
                <div style="margin-top: 8px; text-align: right;">
                    <a href="{target_link}" target="_blank" style="display: inline-block; padding: 5px 12px; background-color: #f1f5f9; color: #0f172a; text-decoration: none; border-radius: 6px; font-size: 11px; font-weight: 600; border: 1px solid #cbd5e1;">
                        원문 확인 &rarr;
                    </a>
                </div>
                """

            mobile_cards_html += f"""
            <div style="background-color: #ffffff; border: 1px solid #e2e8f0; border-left: 4px solid {card_border}; border-radius: 8px; padding: 12px 14px; margin-bottom: 10px; box-shadow: 0 1px 2px rgba(0,0,0,0.03);">
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px;">
                    <div>
                        {badge}
                        <strong style="font-size: 12px; color: #1e293b; margin-left: 5px;">{item.get('display_name')}</strong>
                    </div>
                    <span style="font-size: 11px; color: #94a3b8;">{item.get('date', '-')}</span>
                </div>
                <div style="font-size: 13px; font-weight: 600; color: #0f172a; line-height: 1.4; word-break: break-word;">
                    {item.get('title')}
                </div>
                {link_html}
            </div>
            """

    errors_section = ""
    if errors:
        error_rows = ""
        mobile_error_cards = ""
        for err in errors:
            safe_channel = html.escape(str(err.get("channel", "")))
            safe_error = html.escape(str(err.get("error", "")))
            error_rows += f"""
            <tr style="background-color: #fff5f5; border-bottom: 1px solid #fed7d7;">
                <td style="padding: 8px 10px; font-weight: normal; color: #c53030; font-size: 13px; vertical-align: top; word-wrap: break-word; overflow-wrap: anywhere;">{safe_channel}</td>
                <td style="padding: 8px 10px; color: #9b2c2c; font-family: monospace; font-size: 11px; white-space: pre-wrap; word-wrap: break-word; overflow-wrap: anywhere; word-break: break-all; line-height: 1.45;">{safe_error}</td>
            </tr>
            """
            mobile_error_cards += f"""
            <div style="background-color: #fff5f5; border: 1px solid #fecaca; border-left: 4px solid #dc2626; border-radius: 6px; padding: 10px 12px; margin-bottom: 10px; box-sizing: border-box;">
                <div style="font-size: 13px; font-weight: 600; color: #c53030; margin-bottom: 6px; word-wrap: break-word; overflow-wrap: anywhere;">{safe_channel}</div>
                <div style="color: #9b2c2c; font-family: monospace; font-size: 11px; line-height: 1.45; white-space: pre-wrap; word-wrap: break-word; overflow-wrap: anywhere; word-break: break-all;">{safe_error}</div>
            </div>
            """
        errors_section = f"""
        <h3 style="color: #dc2626; margin-top: 25px; margin-bottom: 10px; font-size: 15px;">
            &#9888; Inspection Required Targets ({len(errors)})
        </h3>
        <div class="mobile-only">
            {mobile_error_cards}
        </div>
        <div class="desktop-only" style="width: 100%; overflow-x: auto; -webkit-overflow-scrolling: touch;">
            <table style="width: 100%; table-layout: fixed; border-collapse: collapse; border: 1px solid #fecaca; font-size: 13px;">
                <thead>
                    <tr style="background-color: #fee2e2; color: #991b1b; text-align: left;">
                        <th style="padding: 8px 10px; width: 30%; font-weight: normal;">Target</th>
                        <th style="padding: 8px 10px; width: 70%; font-weight: normal;">Diagnostic Detail</th>
                    </tr>
                </thead>
                <tbody>
                    {error_rows}
                </tbody>
            </table>
        </div>
        """

    html_content = f"""<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <meta http-equiv="X-UA-Compatible" content="IE=edge">
    <style>
        body {{
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
            margin: 0;
            padding: 10px;
            background-color: #f8fafc;
            -webkit-text-size-adjust: 100%;
        }}
        .container {{
            width: 100%;
            max-width: 900px;
            margin: 0 auto;
            background: #ffffff;
            border-radius: 8px;
            padding: 16px;
            border: 1px solid #e5e7eb;
            box-sizing: border-box;
        }}
        h2 {{
            color: #111827;
            margin-top: 0;
            font-size: 18px;
            line-height: 1.3;
            border-bottom: 3px solid #16a34a;
            padding-bottom: 10px;
        }}
        .meta {{
            color: #4b5563;
            font-size: 13px;
            margin-bottom: 15px;
            line-height: 1.6;
        }}
        .table-wrapper {{
            width: 100%;
            overflow-x: auto;
            -webkit-overflow-scrolling: touch;
            margin-top: 10px;
            border: 1px solid #16a34a;
            border-radius: 4px;
        }}
        .data-table {{
            width: 100%;
            border-collapse: collapse;
            font-size: 13px;
            min-width: 640px;
        }}
        .btn-db {{
            display: inline-block;
            padding: 10px 20px;
            background-color: #16a34a;
            color: #ffffff;
            text-decoration: none;
            border-radius: 6px;
            font-weight: 600;
            font-size: 13px;
        }}

        .mobile-only {{
            display: none;
            max-height: 0px;
            overflow: hidden;
            mso-hide: all;
        }}
        .desktop-only {{
            display: block;
        }}

        @media only screen and (max-width: 600px) {{
            body {{
                padding: 6px !important;
            }}
            .container {{
                padding: 12px !important;
                border-radius: 8px !important;
            }}
            .desktop-only {{
                display: none !important;
                max-height: 0px !important;
                overflow: hidden !important;
            }}
            .mobile-only {{
                display: block !important;
                max-height: none !important;
                overflow: visible !important;
            }}
            .btn-db {{
                display: block !important;
                width: 100% !important;
                box-sizing: border-box !important;
                text-align: center !important;
                padding: 12px 0 !important;
            }}
        }}
    </style>
</head>
<body>
    <div class="container">
        <h2>Regulatory Monitoring Dashboard (Global)</h2>
        <div class="meta">
            <strong>Execution Time:</strong> {execution_time_display} | <strong>New Updates:</strong> {total_new_count} item(s)<br>
            <span>&bull; Comprehensive Multi-Source Tracking (Individual Endpoints Expanded)</span>
        </div>

        <div class="mobile-only">
            <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 10px; margin-bottom: 14px; display: flex; justify-content: space-around; text-align: center;">
                <div>
                    <div style="font-size: 10px; color: #64748b; font-weight: 600;">NEW</div>
                    <div style="font-size: 16px; font-weight: 800; color: {'#16a34a' if total_new_count > 0 else '#64748b'};">{total_new_count}</div>
                </div>
                <div style="border-left: 1px solid #e2e8f0; height: 26px;"></div>
                <div>
                    <div style="font-size: 10px; color: #64748b; font-weight: 600;">MAINT</div>
                    <div style="font-size: 16px; font-weight: 800; color: {'#d97706' if maint_count > 0 else '#64748b'};">{maint_count}</div>
                </div>
                <div style="border-left: 1px solid #e2e8f0; height: 26px;"></div>
                <div>
                    <div style="font-size: 10px; color: #64748b; font-weight: 600;">ERROR</div>
                    <div style="font-size: 16px; font-weight: 800; color: {'#dc2626' if error_count > 0 else '#64748b'};">{error_count}</div>
                </div>
            </div>

            <div style="margin-bottom: 16px;">
                <div style="font-size: 12px; font-weight: 700; color: #0f172a; margin-bottom: 8px;">
                    주요 변경 사항 리포트
                </div>
                {mobile_cards_html}
            </div>
        </div>

        <div class="desktop-only">
            <h3 style="color: #111827; margin-bottom: 8px; font-size: 15px;">
                Regulatory Channels &amp; Endpoints Verification
            </h3>

            <div class="table-wrapper">
                <table class="data-table" style="width: 100%; border-collapse: collapse;">
                    <thead>
                        <tr style="background-color: #16a34a;">
                            <th style="padding: 10px 8px; color: #ffffff; text-align: center; font-size: 13px; font-weight: 600; width: 35px; border-bottom: 1px solid #16a34a;">No</th>
                            <th style="padding: 10px 8px; color: #ffffff; text-align: center; font-size: 13px; font-weight: 600; width: 220px; border-bottom: 1px solid #16a34a;">Source / Endpoint</th>
                            <th style="padding: 10px 8px; color: #ffffff; text-align: center; font-size: 13px; font-weight: 600; width: 90px; border-bottom: 1px solid #16a34a;">Status</th>
                            <th style="padding: 10px 8px; color: #ffffff; text-align: center; font-size: 13px; font-weight: 600; width: 90px; border-bottom: 1px solid #16a34a;">Date</th>
                            <th style="padding: 10px 8px; color: #ffffff; text-align: center; font-size: 13px; font-weight: 600; border-bottom: 1px solid #16a34a;">Latest Record / Title</th>
                            <th style="padding: 10px 8px; color: #ffffff; text-align: center; font-size: 13px; font-weight: 600; width: 65px; border-bottom: 1px solid #16a34a;">Link</th>
                        </tr>
                    </thead>
                    <tbody>
                        {desktop_rows_html}
                    </tbody>
                </table>
            </div>
        </div>

        {errors_section}

        <div style="margin-top: 25px; text-align: center;">
            <a href="{WORKSPACE_URL}" target="_blank" class="btn-db" style="display: inline-block; padding: 10px 20px; background-color: #16a34a; color: #ffffff !important; text-decoration: none; border-radius: 6px; font-weight: 600; font-size: 13px;">
                <span style="color: #ffffff !important; text-decoration: none;">Open a2MDS Workspace &rarr;</span>
            </a>
        </div>
    </div>
</body>
</html>
"""

    msg = MIMEMultipart("alternative")
    msg["From"] = formataddr((SENDER_NAME, GMAIL_SENDER))
    msg["To"] = RECIPIENT_EMAIL
    msg["Subject"] = subject
    msg.attach(MIMEText(html_content, "html", "utf-8"))

    try:
        with smtplib.SMTP_SSL(SMTP_SERVER, SMTP_PORT) as server:
            server.login(GMAIL_SENDER, GMAIL_APP_PASSWORD)
            server.sendmail(GMAIL_SENDER, RECIPIENT_EMAIL, msg.as_string())
        print(f">> Notification HTML table email dispatched successfully to: {RECIPIENT_EMAIL}", flush=True)
    except Exception as e:
        print(f"!! Failed to send email: {str(e)}", flush=True)


# ==========================================
# 3-1. Critical Crash Email Notification
# ==========================================
def send_critical_crash_alert(error_detail):
    if not GMAIL_SENDER or not GMAIL_APP_PASSWORD or not RECIPIENT_EMAIL:
        print("!! Critical alert: Email credentials missing. Cannot dispatch alert.", flush=True)
        return

    now_utc = datetime.now(timezone.utc)
    kst_tz = timezone(timedelta(hours=9))
    now_kst = now_utc.astimezone(kst_tz)

    utc_str = now_utc.strftime("%Y-%m-%d %H:%M:%S UTC")
    kst_str = now_kst.strftime("%Y-%m-%d %H:%M:%S KST")
    today_str = now_kst.strftime("%Y-%m-%d")

    subject = f"[CRITICAL FAILURE: Pipeline Terminated] Regulatory Monitor Crash ({today_str})"

    escaped_error_detail = html.escape(str(error_detail))

    html_content = f"""
    <!DOCTYPE html>
    <html lang="en">
    <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <style>
            body {{ font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background-color: #fef2f2; margin: 0; padding: 12px; }}
            .container {{ width: 100%; max-width: 700px; margin: 0 auto; background: #ffffff; border-radius: 8px; padding: 16px; border: 2px solid #ef4444; box-sizing: border-box; }}
            h2 {{ color: #b91c1c; margin-top: 0; border-bottom: 2px solid #f87171; padding-bottom: 8px; font-size: 18px; }}
            .meta {{ color: #374151; font-size: 13px; margin-bottom: 15px; line-height: 1.6; }}
            .alert-box {{ background-color: #fee2e2; border-left: 4px solid #ef4444; padding: 10px 14px; margin-bottom: 15px; font-size: 13px; color: #991b1b; }}
        </style>
    </head>
    <body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background-color: #fef2f2; margin: 0; padding: 12px;">
        <div class="container" style="width: 100%; max-width: 700px; margin: 0 auto; background: #ffffff; border-radius: 8px; padding: 16px; border: 2px solid #ef4444; box-sizing: border-box;">
            <h2 style="color: #b91c1c; margin-top: 0; border-bottom: 2px solid #f87171; padding-bottom: 8px; font-size: 18px;">&#9888; Critical System Failure: Scraping Pipeline Aborted</h2>
            <div class="meta" style="color: #374151; font-size: 13px; margin-bottom: 15px; line-height: 1.6;">
                <strong>Failure Time:</strong> {utc_str} ({kst_str})<br>
                <strong>Status:</strong> Execution Terminated Before Normal Completion
            </div>
            <div class="alert-box" style="background-color: #fee2e2; border-left: 4px solid #ef4444; padding: 10px 14px; margin-bottom: 15px; font-size: 13px; color: #991b1b;">
                Pipeline execution halted unexpectedly due to a critical system or authentication error. Refer to the stack trace below.
            </div>
            <h4 style="margin-bottom: 6px; color: #374151;">Error Stack Trace:</h4>
            <div style="background-color: #1f2937; color: #f87171; padding: 12px; border-radius: 6px; font-family: monospace; font-size: 11px; line-height: 1.45; white-space: pre-wrap; word-wrap: break-word; overflow-wrap: anywhere; word-break: break-all;">{escaped_error_detail}</div>
        </div>
    </body>
    </html>
    """

    msg = MIMEMultipart("alternative")
    msg["From"] = formataddr((f"{SENDER_NAME} [CRITICAL ALERT]", GMAIL_SENDER))
    msg["To"] = RECIPIENT_EMAIL
    msg["Subject"] = subject
    msg.attach(MIMEText(html_content, "html", "utf-8"))

    try:
        with smtplib.SMTP_SSL(SMTP_SERVER, SMTP_PORT) as server:
            server.login(GMAIL_SENDER, GMAIL_APP_PASSWORD)
            server.sendmail(GMAIL_SENDER, RECIPIENT_EMAIL, msg.as_string())
        print(f">> Critical failure alert email dispatched successfully to: {RECIPIENT_EMAIL}", flush=True)
    except Exception as mail_err:
        print(f"!! Failed to send critical crash alert email: {str(mail_err)}", flush=True)


# ==========================================
# 4. Main Controller
# ==========================================
def main():
    print(">> Connecting to Supabase ('ws_industry_updates')...", flush=True)
    existing_keys = get_existing_keys_supabase(scan_limit=5000)
    print(f">> Loaded recent registered keys count in 'ws_industry_updates' (Max 5000 limit): {len(existing_keys)}", flush=True)

    channel_items = {
        "RMI News": [],
        "EU CAHRA": [],
        "RMI CMRT": [],
        "RMI EMRT": [],
        "RMI AMRT": [],
        "IMDS News": [],
        "IMDS News (Services)": [],
        "IMDS Release Notes(Next)": [],
        "IMDS Professional Blog": [],
        "Assent Content Hub": [],
        "Assent Blog": [],
        "CDX News": [],
        "CDX Updates": [],
        "CDX Events": [],
        "ECHA News": [],
        "COMPASS News": [],
        "EUR-Lex": [],
        "ECHACHEM": [],
    }
    errors = []

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        context = browser.new_context()

        # [1] RMI News
        try:
            items = scrape_rmi_pw(context)
            channel_items["RMI News"] = items
            print(f"[1/15] RMI News (PW): Scanned {len(items)} item(s)", flush=True)
        except Exception as e:
            errors.append({"channel": "RMI News", "error": str(e)})

        # [2] IMDS News
        try:
            page = context.new_page()
            try:
                items = scrape_imds_news(page)
                channel_items["IMDS News"] = items
                print(f"[2/15] IMDS News: Scanned {len(items)} item(s)", flush=True)
            finally:
                page.close()
        except Exception as e:
            errors.append({"channel": "IMDS News", "error": str(e)})

        # [3] IMDS News (Services)
        try:
            page = context.new_page()
            try:
                items = scrape_imds_services_news(page)
                channel_items["IMDS News (Services)"] = items
                print(f"[3/15] IMDS Services: Scanned {len(items)} item(s)", flush=True)
            finally:
                page.close()
        except Exception as e:
            errors.append({"channel": "IMDS News (Services)", "error": str(e)})

        # [4] IMDS Release Notes(Next)
        try:
            page = context.new_page()
            try:
                items = scrape_imds_release_notes(page)
                channel_items["IMDS Release Notes(Next)"] = items
                print(f"[4/15] IMDS Release: Scanned {len(items)} item(s)", flush=True)
            finally:
                page.close()
        except Exception as e:
            errors.append({"channel": "IMDS Release Notes(Next)", "error": str(e)})

        # [5] ECHA News
        try:
            page = context.new_page()
            try:
                items = scrape_echa(page)
                channel_items["ECHA News"] = items
                print(f"[5/15] ECHA News: Scanned {len(items)} item(s)", flush=True)
            finally:
                page.close()
        except Exception as e:
            errors.append({"channel": "ECHA News", "error": str(e)})

        # [6] EUR-Lex
        try:
            page = context.new_page()
            try:
                items = scrape_eurlex(page, errors)
                channel_items["EUR-Lex"] = items
                print(f"[6/15] EUR-Lex: Scanned {len(items)} item(s)", flush=True)
            finally:
                page.close()
        except Exception as e:
            errors.append({"channel": "EUR-Lex", "error": str(e)})

        browser.close()

    # [7] EU CAHRA (Direct API Call)
    try:
        items = scrape_eu_cahra()
        channel_items["EU CAHRA"] = items
        print(f"[7/18] EU CAHRA (API): Scanned {len(items)} item(s)", flush=True)
    except Exception as e:
        errors.append({"channel": "EU CAHRA", "error": str(e)})

    # [8~10] RMI Reporting Templates (CMRT / EMRT / AMRT)
    for idx_num, (ch_name, tpl_code) in enumerate(
        [("RMI CMRT", "CMRT"), ("RMI EMRT", "EMRT"), ("RMI AMRT", "AMRT")],
        start=8,
    ):
        try:
            items = scrape_rmi_template(ch_name, tpl_code)
            channel_items[ch_name] = items
            print(f"[{idx_num}/18] {ch_name}: Scanned {len(items)} item(s)", flush=True)
        except Exception as e:
            errors.append({"channel": ch_name, "error": str(e)})

    # [8] ECHACHEM
    items = scrape_echachem_api(errors)
    channel_items["ECHACHEM"] = items
    print(f"[8/15] ECHACHEM: Scanned {len(items)} item(s)", flush=True)

    # [9] IMDS Professional Blog
    try:
        items = scrape_imds_pro()
        channel_items["IMDS Professional Blog"] = items
        print(f"[9/15] IMDS Pro: Scanned {len(items)} item(s)", flush=True)
    except Exception as e:
        errors.append({"channel": "IMDS Professional Blog", "error": str(e)})

    # [10] Assent Content Hub
    try:
        items = scrape_assent()
        channel_items["Assent Content Hub"] = items
        print(f"[10/15] Assent Content Hub: Scanned {len(items)} item(s)", flush=True)
    except Exception as e:
        errors.append({"channel": "Assent Content Hub", "error": str(e)})

    # [11] Assent Blog
    try:
        items = scrape_assent_blog()
        channel_items["Assent Blog"] = items
        print(f"[11/15] Assent Blog: Scanned {len(items)} item(s)", flush=True)
    except Exception as e:
        errors.append({"channel": "Assent Blog", "error": str(e)})

    # [12] CDX News
    try:
        items = scrape_cdx()
        channel_items["CDX News"] = items
        print(f"[12/15] CDX News: Scanned {len(items)} item(s)", flush=True)
    except Exception as e:
        errors.append({"channel": "CDX News", "error": str(e)})

    # [13] CDX Updates
    try:
        items = scrape_cdx_updates()
        channel_items["CDX Updates"] = items
        print(f"[13/15] CDX Updates: Scanned {len(items)} item(s)", flush=True)
    except Exception as e:
        errors.append({"channel": "CDX Updates", "error": str(e)})

    # [14] CDX Events
    try:
        items = scrape_cdx_events()
        channel_items["CDX Events"] = items
        print(f"[14/15] CDX Events: Scanned {len(items)} item(s)", flush=True)
    except Exception as e:
        errors.append({"channel": "CDX Events", "error": str(e)})

    # [15] COMPASS News
    try:
        items = scrape_compass()
        channel_items["COMPASS News"] = items
        print(f"[15/15] COMPASS News: Scanned {len(items)} item(s)", flush=True)
    except Exception as e:
        errors.append({"channel": "COMPASS News", "error": str(e)})

    desired_order = [
        "RMI News",
        "EU CAHRA",
        "RMI CMRT",
        "RMI EMRT",
        "RMI AMRT",
        "IMDS News",
        "IMDS News (Services)",
        "IMDS Release Notes(Next)",
        "IMDS Professional Blog",
        "Assent Content Hub",
        "Assent Blog",
        "CDX News",
        "CDX Updates",
        "CDX Events",
        "ECHA News",
        "COMPASS News",
        "EUR-Lex",
        "ECHACHEM",
    ]

    now_kst_str = datetime.now(timezone(timedelta(hours=9))).strftime("%Y-%m-%d %H:%M:%S")
    new_supabase_records = []
    display_rows = []
    total_new_items_count = 0

    print("\n>> Processing entries & compiling expanded dashboard rows...", flush=True)
    for channel_name in desired_order:
        raw_items = channel_items.get(channel_name, [])
        items = [raw_items] if isinstance(raw_items, dict) else (raw_items or [])

        if channel_name in ["EUR-Lex", "ECHACHEM"]:
            grouped_by_target = {}
            for item in items:
                if not isinstance(item, dict):
                    continue
                t_name = item.get("target_name", channel_name)
                grouped_by_target.setdefault(t_name, []).append(item)

            for t_name, sub_items in grouped_by_target.items():
                new_sub_items = []
                for sub_item in sub_items:
                    if not isinstance(sub_item, dict):
                        continue
                    if sub_item.get("is_placeholder") or sub_item.get("has_error") or sub_item.get("is_maintenance"):
                        continue
                    if sub_item["key"] not in existing_keys:
                        new_supabase_records.append({
                            "unique_key": sub_item["key"],
                            "monitored_at": now_kst_str,
                            "region": "Global",
                            "source_endpoint": sub_item.get("target_name", sub_item["channel"]),
                            "source_url": sub_item.get("source_url", ""),
                            "published_date": sub_item["date"],
                            "title": sub_item["title"],
                            "link_url": sub_item["url"],
                            "status": "New",
                        })
                        existing_keys.add(sub_item["key"])
                        new_sub_items.append(sub_item)
                        total_new_items_count += 1
                        print(f">> [NEW QUEUED] {t_name}: {sub_item['title'][:35]}...", flush=True)

                primary_item = sub_items[0] if sub_items else {}

                if primary_item.get("has_error"):
                    display_rows.append({
                        "display_name": t_name,
                        "status": "ERROR",
                        "date": "-",
                        "title": primary_item.get("title", "Scan Failed (See diagnostic below)"),
                        "link_url": primary_item.get("url", "#"),
                        "source_url": primary_item.get("source_url", "#"),
                    })
                elif primary_item.get("is_maintenance"):
                    display_rows.append({
                        "display_name": t_name,
                        "status": "MAINTENANCE",
                        "date": "-",
                        "title": primary_item.get("title", "Site Maintenance (Temporarily Unavailable - 점검 중 모니터링 불가)"),
                        "link_url": primary_item.get("url", "#"),
                        "source_url": primary_item.get("source_url", "#"),
                    })
                elif new_sub_items:
                    for new_item in new_sub_items:
                        display_rows.append({
                            "display_name": t_name,
                            "status": "NEW",
                            "date": new_item["date"],
                            "title": new_item["title"],
                            "link_url": new_item["url"],
                            "source_url": new_item["source_url"],
                        })
                else:
                    display_rows.append({
                        "display_name": t_name,
                        "status": "NO UPDATE",
                        "date": primary_item.get("date", "-"),
                        "title": primary_item.get("title", "No active updates found"),
                        "link_url": primary_item.get("url", "#"),
                        "source_url": primary_item.get("source_url", "#"),
                    })

        else:
            new_items_for_channel = []
            for item in items:
                if not isinstance(item, dict):
                    continue
                if item.get("is_maintenance") or item.get("has_error"):
                    continue
                if item["key"] not in existing_keys:
                    new_supabase_records.append({
                        "unique_key": item["key"],
                        "monitored_at": now_kst_str,
                        "region": "Global",
                        "source_endpoint": item["channel"],
                        "source_url": item.get("source_url", CHANNEL_BASE_URLS.get(channel_name, "")),
                        "published_date": item["date"],
                        "title": item["title"],
                        "link_url": item["url"],
                        "status": "New",
                    })
                    existing_keys.add(item["key"])
                    new_items_for_channel.append(item)
                    total_new_items_count += 1
                    print(f">> [NEW QUEUED] {item['channel']}: {item['title'][:35]}...", flush=True)

            channel_source_url = CHANNEL_BASE_URLS.get(channel_name, "#")
            err_matched = [e for e in errors if e["channel"] == channel_name]
            has_item_error = any(isinstance(it, dict) and it.get("has_error") for it in items)

            if (err_matched and not items) or has_item_error:
                err_title = items[0].get("title") if items and items[0].get("has_error") else "Scan Failed (See diagnostic below)"
                if has_item_error and not err_matched:
                    errors.append({"channel": channel_name, "error": err_title})
                display_rows.append({
                    "display_name": channel_name,
                    "status": "ERROR",
                    "date": "-",
                    "title": err_title,
                    "link_url": channel_source_url,
                    "source_url": channel_source_url,
                })
            elif items and items[0].get("is_maintenance"):
                display_rows.append({
                    "display_name": channel_name,
                    "status": "MAINTENANCE",
                    "date": "-",
                    "title": items[0].get("title", "Site Maintenance (Temporarily Unavailable - 점검 중 모니터링 불가)"),
                    "link_url": items[0].get("url", channel_source_url),
                    "source_url": channel_source_url,
                })
            elif new_items_for_channel:
                for new_item in new_items_for_channel:
                    display_rows.append({
                        "display_name": channel_name,
                        "status": "NEW",
                        "date": new_item["date"],
                        "title": new_item["title"],
                        "link_url": new_item["url"],
                        "source_url": channel_source_url,
                    })
            elif items:
                latest_item = items[0]
                display_rows.append({
                    "display_name": channel_name,
                    "status": "NO UPDATE",
                    "date": latest_item["date"],
                    "title": latest_item["title"],
                    "link_url": latest_item["url"],
                    "source_url": channel_source_url,
                })
            else:
                display_rows.append({
                    "display_name": channel_name,
                    "status": "NO UPDATE",
                    "date": "-",
                    "title": "No active updates found",
                    "link_url": channel_source_url,
                    "source_url": channel_source_url,
                })

    print(">> Inserting NEW records into Supabase 'ws_industry_updates'...", flush=True)
    insert_new_industry_updates_supabase(new_supabase_records)

    print(">> Synchronizing 'Global' channels to Supabase 'ws_monitoring_channels'...", flush=True)
    sync_channels_supabase("Global", display_rows, now_kst_str)

    send_email_report(display_rows, total_new_items_count, errors)
    print(">> Monitoring process completed successfully.", flush=True)


if __name__ == "__main__":
    try:
        main()
    except Exception as unhandled_error:
        error_trace = traceback.format_exc()
        print(f"\n!! [FATAL UNHANDLED EXCEPTION DETECTED]\n{error_trace}", flush=True)
        send_critical_crash_alert(error_trace)
        sys.exit(1)