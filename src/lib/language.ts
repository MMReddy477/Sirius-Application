"use client";

import { useEffect, useSyncExternalStore } from "react";

export type Language = "en" | "te";
const storageKey = "sirius-language";
let fallback: Language = "en";
const telugu: Record<string, string> = {
  "Current month": "ప్రస్తుత నెల",
  "4 Flats per Floor": "అంతస్తుకు 4 ఫ్లాట్లు", "4 Flats / Floor": "అంతస్తుకు 4 ఫ్లాట్లు",
  "Sample": "నమూనా", "Sample date": "నమూనా తేదీ", "Sample data — design preview": "నమూనా సమాచారం — డిజైన్ ప్రివ్యూ",
  "Sample data is for preview only. Published reports will appear here once available.": "ఈ నమూనా సమాచారం ప్రివ్యూ కోసం మాత్రమే. ప్రచురించిన నివేదికలు అందుబాటులోకి వచ్చిన తరువాత ఇక్కడ కనిపిస్తాయి.",
  "Water supply: Normal": "నీటి సరఫరా: సాధారణం", "Monthly residents’ meeting — {date}": "నెలవారీ నివాసుల సమావేశం — {date}", "Community celebrations — {date}": "సమాజ వేడుకలు — {date}",
  "MY ABODE": "మై అబోడ్", "THE SIRIUS": "ది సిరియస్", "MY ABODE THE SIRIUS": "మై అబోడ్ ది సిరియస్",
  "Home": "హోమ్", "Accounts": "ఖాతాలు", "Expenses": "ఖర్చులు", "Reports": "నివేదికలు", "Notices": "ప్రకటనలు", "Events": "కార్యక్రమాలు", "Facilities": "సౌకర్యాలు", "Contact": "సంప్రదించండి",
  "Resident Login": "నివాసుల లాగిన్", "Main navigation": "ప్రధాన నావిగేషన్", "Toggle navigation": "మెనూ తెరవండి లేదా మూసివేయండి", "Language options": "భాషను ఎంచుకోండి",
  "My Abode The Sirius home": "మై అబోడ్ ది సిరియస్ హోమ్",
  "Our Home. Our Community.": "మన ఇల్లు. మన సమాజం.", "A transparent, well-managed and caring residential community.": "పారదర్శకమైన, సమర్థవంతంగా నిర్వహించబడే, ఆదరణగల నివాస సమాజం.", "20 Flats": "20 ఫ్లాట్లు", "4 Blocks": "4 బ్లాకులు", "5 Floors": "5 అంతస్తులు", "(4 Flats / Floor)": "(అంతస్తుకు 4 ఫ్లాట్లు)", "One Community": "ఒకే సమాజం",
  "per flat": "ప్రతి ఫ్లాట్‌కు",
  "Latest statement": "తాజా నివేదిక", "Last Published": "చివరి ప్రచురణ", "Published": "ప్రచురించబడింది", "Finalized Statement": "ఖరారు చేసిన నివేదిక", "Corrected Statement": "సవరించిన నివేదిక", "Verified by Committee": "కమిటీ ద్వారా ధృవీకరించబడింది", "Loading…": "లోడ్ అవుతోంది…", "Not published": "ప్రచురించలేదు", "Reporting month": "నివేదిక నెల", "Reporting year": "నివేదిక సంవత్సరం", "Latest": "తాజాది",
  "draft": "ముసాయిదా", "provisional": "తాత్కాలికం", "finalized": "ఖరారు అయింది", "corrected": "సవరించబడింది",
  "Financial Transparency": "ఆర్థిక పారదర్శకత", "Financial Overview": "ఆర్థిక సంగ్రహం", "Opening Balance": "ప్రారంభ నిల్వ", "Expected Maintenance": "రావలసిన నిర్వహణ రుసుము", "Maintenance Received": "అందిన నిర్వహణ రుసుము", "Pending Maintenance": "నిర్వహణ బకాయిలు", "Other Income": "ఇతర ఆదాయం", "Total Income": "మొత్తం ఆదాయం", "Total Expenditure": "మొత్తం ఖర్చు", "Total Funds Received": "అందిన మొత్తం నిధులు", "Monthly Surplus": "నెలవారీ మిగులు", "Closing Available Balance": "ముగింపు అందుబాటు నిల్వ",
  "Published financial data is temporarily unavailable. Please try again later.": "ప్రచురించిన ఆర్థిక సమాచారం తాత్కాలికంగా అందుబాటులో లేదు. దయచేసి తరువాత మళ్లీ ప్రయత్నించండి.",
  "Maintenance Collection": "నిర్వహణ రుసుము వసూళ్లు", "Maintenance collected": "వసూలైన నిర్వహణ రుసుము", "Paid": "చెల్లించారు", "Partial": "పాక్షికం", "Pending": "పెండింగ్", "Target": "లక్ష్యం", "{paid} of 20 flats fully paid": "20 ఫ్లాట్లలో {paid} పూర్తిగా చెల్లించాయి", "{count} pending": "{count} పెండింగ్‌లో ఉన్నాయి", "Awaiting published collection": "వసూళ్ల వివరాల ప్రచురణ కోసం వేచి ఉంది", "— pending": "— పెండింగ్‌లో ఉన్నాయి",
  "Where Our Money is Spent": "మన డబ్బు ఎక్కడ ఖర్చవుతోంది", "Where Our Money Goes": "మన డబ్బు ఎక్కడ ఖర్చవుతోంది", "Expenditure Breakdown": "ఖర్చుల వివరాలు", "Expenditure by category": "విభాగాల వారీగా ఖర్చులు", "No published expenditure": "ఖర్చులు ప్రచురించలేదు", "No approved expenditure has been published.": "ఆమోదించిన ఖర్చులు ఇంకా ప్రచురించలేదు.",
  "Income vs Expenditure": "ఆదాయం మరియు ఖర్చులు", "Income versus expenditure": "ఆదాయం మరియు ఖర్చులు", "(Last 6 Months)": "(గత 6 నెలలు)", "Income": "ఆదాయం", "Expenditure": "ఖర్చులు", "No approved history is available for this period.": "ఈ కాలానికి ఆమోదించిన గత వివరాలు అందుబాటులో లేవు.",
  "Community reports": "సమాజ నివేదికలు", "Quick Reports": "త్వరిత నివేదికలు", "Monthly Statement": "నెలవారీ నివేదిక", "Expenditure Details": "ఖర్చుల వివరాలు", "Annual Accounts": "వార్షిక ఖాతాలు", "Past Months": "గత నెలలు", "Festival Accounts": "పండుగ ఖాతాలు", "Download Reports (PDF)": "నివేదికలు డౌన్‌లోడ్ (PDF)", "Share Statement": "నివేదికను పంచుకోండి",
  "Community Updates": "సమాజ తాజా సమాచారం", "View All": "అన్నీ చూడండి", "Water supply: Awaiting published status": "నీటి సరఫరా: స్థితి ప్రచురణ కోసం వేచి ఉంది", "Regular supply to all flats": "అన్ని ఫ్లాట్లకు సాధారణ నీటి సరఫరా", "Active": "ప్రస్తుతం", "Monthly residents’ meeting": "నెలవారీ నివాసుల సమావేశం", "10 Dec 2026 · 6:00 PM · Community Hall": "10 డిసెం 2026 · సా. 6:00 · కమ్యూనిటీ హాల్", "Reminder": "గుర్తుచేయి", "Reminder added to your calendar.": "మీ క్యాలెండర్‌లో గుర్తుచేయింపు చేర్చబడింది.", "Monthly residents’ meeting: Check notices": "నెలవారీ నివాసుల సమావేశం: ప్రకటనలు చూడండి", "Community celebrations: Check events": "సమాజ వేడుకలు: కార్యక్రమాలు చూడండి",
  "Transparency": "పారదర్శకత", "Trust": "నమ్మకం", "Togetherness": "ఐకమత్యం", "Committee Verified Accounts": "కమిటీ ధృవీకరించిన ఖాతాలు", "Transparent": "పారదర్శకం", "Secure": "సురక్షితం", "Community Managed": "సమాజ నిర్వహణ", "Mobile navigation": "మొబైల్ నావిగేషన్", "More": "మరిన్ని", "Residential Community": "నివాస సమాజం", "Community Information": "సమాజ సమాచారం", "Community information": "సమాజ సమాచారం", "Close information": "సమాచారాన్ని మూసివేయండి",
  "Unable to share this statement. Please try again.": "ఈ నివేదికను పంచుకోవడం సాధ్యం కాలేదు. దయచేసి మళ్లీ ప్రయత్నించండి.",
  "No approved statement has been published yet. Reports will be available here after publication.": "ఆమోదించిన నివేదిక ఇంకా ప్రచురించలేదు. ప్రచురించిన తరువాత నివేదికలు ఇక్కడ అందుబాటులో ఉంటాయి.",
  "No official notices have been published yet.": "అధికారిక ప్రకటనలు ఇంకా ప్రచురించలేదు.", "No community events have been published yet.": "సమాజ కార్యక్రమాలు ఇంకా ప్రచురించలేదు.",
  "Community facilities include water management, visitor access, parking, and maintenance. Sign in to the resident portal to access services.": "సమాజ సౌకర్యాలలో నీటి నిర్వహణ, సందర్శకుల ప్రవేశం, పార్కింగ్ మరియు నిర్వహణ ఉన్నాయి. సేవలను పొందడానికి నివాసుల పోర్టల్‌లో లాగిన్ అవ్వండి.",
  "Association contact details have not been configured yet.": "సంఘం సంప్రదింపు వివరాలు ఇంకా నమోదు చేయలేదు.", "No approved annual accounts have been published yet.": "ఆమోదించిన వార్షిక ఖాతాలు ఇంకా ప్రచురించలేదు.", "No approved festival accounts have been published yet.": "ఆమోదించిన పండుగ ఖాతాలు ఇంకా ప్రచురించలేదు.",
  "Photograph of My Abode The Sirius residential building": "మై అబోడ్ ది సిరియస్ నివాస భవనం చిత్రం",
  "Welcome back": "తిరిగి స్వాగతం", "Sign in to your resident portal": "మీ నివాసుల పోర్టల్‌లో లాగిన్ అవ్వండి", "Email address": "ఇమెయిల్ చిరునామా", "Password": "పాస్‌వర్డ్", "Sign in": "లాగిన్ అవ్వండి", "Admin preview": "నిర్వాహకుల ప్రివ్యూ", "Security preview": "భద్రతా సిబ్బంది ప్రివ్యూ", "Close login": "లాగిన్ మూసివేయండి",
  "Approved expenditure report": "ఆమోదించిన ఖర్చుల నివేదిక", "Print / PDF": "ముద్రణ / PDF", "Reporting period": "నివేదిక కాలం", "Status": "స్థితి", "Loading approved records...": "ఆమోదించిన వివరాలు లోడ్ అవుతున్నాయి...", "No approved expenditure details": "ఆమోదించిన ఖర్చుల వివరాలు లేవు", "Transaction-level details appear only after authorized publication.": "అధికారికంగా ప్రచురించిన తరువాత మాత్రమే లావాదేవీల వివరాలు కనిపిస్తాయి.", "Unable to load approved expenditure details. Please try again.": "ఆమోదించిన ఖర్చుల వివరాలను లోడ్ చేయలేకపోయాం. దయచేసి మళ్లీ ప్రయత్నించండి.", "Date": "తేదీ", "Category": "విభాగం", "Description": "వివరణ", "Amount": "మొత్తం",
  "Water Tankers": "నీటి ట్యాంకర్లు", "Water Tanker": "నీటి ట్యాంకర్", "Water": "నీరు", "Security": "భద్రత", "Electricity (Common)": "ఉమ్మడి విద్యుత్", "Electricity": "విద్యుత్", "Common Electricity": "ఉమ్మడి విద్యుత్", "Housekeeping": "శుభ్రత సేవలు", "Lift Maintenance": "లిఫ్ట్ నిర్వహణ", "Other": "ఇతరాలు", "Repairs": "మరమ్మతులు", "Maintenance": "నిర్వహణ", "Plumbing": "ప్లంబింగ్", "Gardening": "తోట నిర్వహణ", "Festival": "పండుగ", "Salaries": "జీతాలు", "Insurance": "బీమా", "Administration": "పరిపాలన",
};
const normalizedCategories = Object.fromEntries(Object.entries(telugu).map(([key, value]) => [key.toLowerCase(), value]));

function subscribe(callback: () => void) {
  window.addEventListener("sirius-language-change", callback);
  window.addEventListener("storage", callback);
  return () => { window.removeEventListener("sirius-language-change", callback); window.removeEventListener("storage", callback); };
}
function getLanguage(): Language {
  try { return localStorage.getItem(storageKey) === "te" ? "te" : "en"; } catch { return fallback; }
}
export function useLanguage() {
  const language = useSyncExternalStore(subscribe, getLanguage, () => "en" as Language);
  useEffect(() => { document.documentElement.lang = language; }, [language]);
  const setLanguage = (next: Language) => {
    fallback = next;
    try { localStorage.setItem(storageKey, next); } catch { /* Keep language selection in memory when browser storage is disabled. */ }
    window.dispatchEvent(new Event("sirius-language-change"));
  };
  const t = (text: string, replacements?: Record<string, string | number>) => {
    let translated = language === "te" ? telugu[text] ?? text : text;
    for (const [key, value] of Object.entries(replacements ?? {})) translated = translated.replaceAll(`{${key}}`, String(value));
    return translated;
  };
  const categoryLabel = (category: string) => {
    const label = category.replaceAll("_", " ");
    return language === "te" ? normalizedCategories[label.toLowerCase()] ?? label : label;
  };
  return { language, setLanguage, t, categoryLabel, locale: language === "te" ? "te-IN" : "en-IN" };
}
