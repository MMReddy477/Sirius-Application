"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import {
  Bell, Building2, CalendarDays, ChartNoAxesCombined, Check, CheckCircle2, ChevronDown,
  Cloud, Coins, Database, Globe, HardDrive, Info, MapPin, MessageCircle,
  KeyRound, MoreVertical, Plus, RefreshCw, Settings, Users, Wallet,
} from "lucide-react";
import { useLanguage } from "@/src/lib/language";
import { createAuthenticatedSupabaseBrowserClient } from "@/src/lib/supabase/browser";
import { getFlatSeriesDetails } from "@/src/lib/apartment/flat-layout";
import styles from "./settings.module.css";
import ValidatedForm from "./ValidatedForm";
import { parseMoney } from "@/src/lib/forms/validation";
import { notifyFinanceUpdated } from "@/src/lib/finance/updates";

type SettingsTab = "General" | "Maintenance" | "Notifications" | "Users & Access" | "System";
type NotificationPreferences = {
  maintenanceDue: boolean;
  amcRenewal: boolean;
  monthlyAccount: boolean;
  generalNotices: boolean;
};
type SettingsDraft = {
  name: string;
  location: string;
  monthlyRate: string;
  effectiveFrom: string;
  autoCreateMonthlyBills: boolean;
  financialYearStart: string;
  notificationPreferences: NotificationPreferences;
  whatsappRemindersEnabled: boolean;
  whatsappReminderDays: number;
  whatsappIncludePendingFlats: boolean;
};
type UserRecord = { id: string; email: string | null; role: string; active: boolean };
type BackupStatus = {
  walgEnabled: boolean;
  pitrEnabled: boolean;
  latestBackup: { insertedAt: string; isPhysical: boolean; status: string } | null;
};
type CorpusFundDraft = {
  ratePerSqFt: string;
  flats: { flatId: string; flatNumber: string; floorNumber: number; areaSqFt: string }[];
};
type SettingsResponse = {
  settings: Omit<SettingsDraft, "monthlyRate"> & { monthlyRatePaise: string };
  users: UserRecord[];
  userDirectoryMessage: string | null;
  currentUserId: string;
  currentUserRole: "super_admin" | "admin";
};
type CorpusFundSettingsResponse = {
  ratePaisePerSqFt: string;
  flats: { flatId: string; flatNumber: string; floorNumber: number; areaSqFt: number | null }[];
};
type ApiError = { error?: { message?: string } };

const tabs: { label: SettingsTab; icon: typeof Settings }[] = [
  { label: "General", icon: Settings },
  { label: "Maintenance", icon: Coins },
  { label: "Notifications", icon: Bell },
  { label: "Users & Access", icon: Users },
  { label: "System", icon: Database },
];

const defaultPreferences: NotificationPreferences = {
  maintenanceDue: true,
  amcRenewal: true,
  monthlyAccount: true,
  generalNotices: true,
};
const defaultApartmentLocation = "Suryodhaya colony,Bandlaguda Jagir Hyderabad";

function financialYearStart() {
  const now = new Date();
  const year = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
  return `${year}-04-01`;
}

function rupeesFromPaise(value: string) {
  try {
    const paise = BigInt(value);
    return `${paise / 100n}.${String(paise % 100n).padStart(2, "0")}`;
  } catch {
    return "0.00";
  }
}

function paiseFromRupees(value: string) {
  return parseMoney(value)?.toString() ?? null;
}

function corpusContributionLabel(rateRupees: string, areaSqFt: string) {
  const ratePaise = paiseFromRupees(rateRupees);
  if (ratePaise === null || !/^[1-9]\d*$/.test(areaSqFt)) return "—";
  const amountPaise = BigInt(ratePaise) * BigInt(areaSqFt);
  if (amountPaise > 9223372036854775807n) return "—";
  return `₹${rupeesFromPaise(amountPaise.toString())}`;
}

function defaultDraft(): SettingsDraft {
  return {
    name: "MY ABODE THE SIRIUS",
    location: defaultApartmentLocation,
    monthlyRate: "",
    effectiveFrom: new Date().toISOString().slice(0, 7),
    autoCreateMonthlyBills: true,
    financialYearStart: financialYearStart(),
    notificationPreferences: { ...defaultPreferences },
    whatsappRemindersEnabled: false,
    whatsappReminderDays: 3,
    whatsappIncludePendingFlats: true,
  };
}

async function messageFrom(response: Response) {
  try {
    const payload = await response.json() as ApiError;
    return payload.error?.message ?? "The settings request could not be completed.";
  } catch {
    return "The settings service returned an invalid response.";
  }
}

function Toggle({ label, checked, onChange, disabled = false }: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      className={`${styles.toggle} ${checked ? styles.toggleOn : ""}`}
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
    ><span /></button>
  );
}

function CardHeader({ icon: Icon, children, gold = false }: { icon: typeof Settings; children: ReactNode; gold?: boolean }) {
  return <h2 className={styles.cardHeader}><Icon className={gold ? styles.goldIcon : ""} size={22} />{children}</h2>;
}

function SaveButton({ onClick, disabled, children = "Save Changes" }: { onClick: () => void; disabled: boolean; children?: string }) {
  return <button type="button" className={styles.saveButton} onClick={onClick} disabled={disabled}><Check size={16} />{children}</button>;
}

export default function SettingsModule() {
  const { t } = useLanguage();
  const [activeTab, setActiveTab] = useState<SettingsTab>("General");
  const [draft, setDraft] = useState<SettingsDraft>(defaultDraft);
  const draftRef = useRef(draft);
  const settingsRequestId = useRef(0);
  const hasLoadedSettingsRef = useRef(false);
  const [savedDraftJson, setSavedDraftJson] = useState<string | null>(null);
  const [corpusDraft, setCorpusDraft] = useState<CorpusFundDraft>({ ratePerSqFt: "0.00", flats: [] });
  const corpusDraftRef = useRef(corpusDraft);
  const savedCorpusDraftJsonRef = useRef<string | null>(null);
  const [savedCorpusDraftJson, setSavedCorpusDraftJson] = useState<string | null>(null);
  const [savingCorpus, setSavingCorpus] = useState(false);
  const [corpusNotice, setCorpusNotice] = useState("");
  const [corpusLoadError, setCorpusLoadError] = useState("");
  const [corpusLoading, setCorpusLoading] = useState(false);
  const [users, setUsers] = useState<UserRecord[]>([]);
  const [currentUserId, setCurrentUserId] = useState("");
  const [currentUserRole, setCurrentUserRole] = useState<"super_admin" | "admin">("admin");
  const [userDirectoryMessage, setUserDirectoryMessage] = useState<string | null>(null);
  const [backupStatus, setBackupStatus] = useState<BackupStatus | null>(null);
  const [backupMessage, setBackupMessage] = useState("");
  const [refreshingBackups, setRefreshingBackups] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [connected, setConnected] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [userName, setUserName] = useState("");
  const [userEmail, setUserEmail] = useState("");
  const [userRole, setUserRole] = useState("committee");
  const [inviting, setInviting] = useState(false);
  const [testingWhatsApp, setTestingWhatsApp] = useState(false);
  const [updatingUserId, setUpdatingUserId] = useState("");
  const [changingPassword, setChangingPassword] = useState(false);
  const [passwordNotice, setPasswordNotice] = useState<{ message: string; error: boolean } | null>(null);

  const updateDraft = useCallback((patch: Partial<SettingsDraft>) => {
    setDraft(current => {
      const updatedDraft = { ...current, ...patch };
      draftRef.current = updatedDraft;
      return updatedDraft;
    });
  }, []);

  const updateCorpusDraft = useCallback((update: (current: CorpusFundDraft) => CorpusFundDraft) => {
    setCorpusDraft(current => {
      const updatedDraft = update(current);
      corpusDraftRef.current = updatedDraft;
      return updatedDraft;
    });
  }, []);

  const loadSettings = useCallback(async (expectedDraftJson?: string, showLoading = true) => {
    const requestId = ++settingsRequestId.current;
    if (showLoading) setLoading(true);
    setLoadError("");
    try {
      let response: Response | null = null;
      let lastError: Error | null = null;
      for (let attempt = 0; attempt < 3; attempt += 1) {
        try {
          const candidate = await fetch("/api/admin/settings", { cache: "no-store" });
          if (candidate.ok) {
            response = candidate;
            break;
          }
          lastError = new Error(await messageFrom(candidate));
          if (candidate.status < 500 || attempt === 2) throw lastError;
        } catch (error) {
          if (error === lastError || attempt === 2) throw error;
          lastError = error instanceof Error ? error : new Error("Settings could not be loaded.");
        }
        await new Promise(resolve => window.setTimeout(resolve, 250 * (attempt + 1)));
      }
      if (!response) throw lastError ?? new Error("Settings could not be loaded.");
      const payload = await response.json() as SettingsResponse;
      const loadedDraft = {
        ...payload.settings,
        location: payload.settings.location.trim() || defaultApartmentLocation,
        monthlyRate: rupeesFromPaise(payload.settings.monthlyRatePaise),
      };
      if (requestId !== settingsRequestId.current
        || (expectedDraftJson !== undefined && JSON.stringify(draftRef.current) !== expectedDraftJson)) {
        return null;
      }
      draftRef.current = loadedDraft;
      setDraft(loadedDraft);
      setSavedDraftJson(JSON.stringify(loadedDraft));
      setUsers(payload.users);
      setUserDirectoryMessage(payload.userDirectoryMessage);
      setCurrentUserId(payload.currentUserId);
      setCurrentUserRole(payload.currentUserRole);
      setConnected(true);
      hasLoadedSettingsRef.current = true;
      return payload.settings.monthlyRatePaise;
    } catch (error) {
      if (requestId !== settingsRequestId.current
        || (expectedDraftJson !== undefined && JSON.stringify(draftRef.current) !== expectedDraftJson)) {
        return null;
      }
      const message = error instanceof Error ? error.message : "Settings could not be loaded.";
      if (hasLoadedSettingsRef.current) {
        setNotice(`Settings could not be refreshed. Previously loaded values remain available. ${message}`);
      } else {
        setConnected(false);
        setLoadError(message);
      }
      return null;
    } finally {
      if (showLoading && requestId === settingsRequestId.current) setLoading(false);
    }
  }, []);

  const loadCorpusSettings = useCallback(async () => {
    setCorpusLoading(true);
    setCorpusLoadError("");
    try {
      const month = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }).slice(0, 7);
      const response = await fetch(`/api/admin/settings/corpus-fund?month=${encodeURIComponent(month)}`, { cache: "no-store" });
      if (!response.ok) throw new Error(await messageFrom(response));
      const payload = await response.json() as CorpusFundSettingsResponse;
      if (!/^(0|[1-9]\d*)$/.test(payload.ratePaisePerSqFt) || !Array.isArray(payload.flats)) {
        throw new Error("The Corpus Fund settings service returned invalid data.");
      }
      const loadedCorpusDraft: CorpusFundDraft = {
        ratePerSqFt: rupeesFromPaise(payload.ratePaisePerSqFt),
        flats: payload.flats.map(flat => ({
          flatId: flat.flatId,
          flatNumber: flat.flatNumber,
          floorNumber: flat.floorNumber,
          areaSqFt: flat.areaSqFt === null ? "" : String(flat.areaSqFt),
        })),
      };
      const currentCorpusDraftJson = JSON.stringify(corpusDraftRef.current);
      if (savedCorpusDraftJsonRef.current === null || currentCorpusDraftJson === savedCorpusDraftJsonRef.current) {
        const loadedCorpusDraftJson = JSON.stringify(loadedCorpusDraft);
        corpusDraftRef.current = loadedCorpusDraft;
        setCorpusDraft(loadedCorpusDraft);
        savedCorpusDraftJsonRef.current = loadedCorpusDraftJson;
        setSavedCorpusDraftJson(loadedCorpusDraftJson);
      }
    } catch (error) {
      setCorpusLoadError(error instanceof Error ? error.message : "Corpus Fund settings could not be loaded.");
    } finally {
      setCorpusLoading(false);
    }
  }, []);

  const loadBackups = useCallback(async () => {
    setRefreshingBackups(true);
    setBackupMessage("");
    try {
      const response = await fetch("/api/admin/settings/backups", { cache: "no-store" });
      if (!response.ok) throw new Error(await messageFrom(response));
      setBackupStatus(await response.json() as BackupStatus);
    } catch (error) {
      setBackupStatus(null);
      setBackupMessage(error instanceof Error ? error.message : "Backup status could not be loaded.");
    } finally {
      setRefreshingBackups(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadSettings();
      void loadBackups();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadBackups, loadSettings]);

  useEffect(() => {
    if (!connected) return;
    const timer = window.setTimeout(() => void loadCorpusSettings(), 0);
    return () => window.clearTimeout(timer);
  }, [connected, loadCorpusSettings]);

  useEffect(() => {
    if (!connected || saving || savedDraftJson === null || JSON.stringify(draft) !== savedDraftJson) return;
    let refreshTimer: number | undefined;
    const refreshIfUnchanged = () => {
      if (document.visibilityState !== "visible" || JSON.stringify(draft) !== savedDraftJson) return;
      if (refreshTimer !== undefined) window.clearTimeout(refreshTimer);
      refreshTimer = window.setTimeout(() => void loadSettings(savedDraftJson, false), 100);
    };
    window.addEventListener("focus", refreshIfUnchanged);
    document.addEventListener("visibilitychange", refreshIfUnchanged);
    return () => {
      window.removeEventListener("focus", refreshIfUnchanged);
      document.removeEventListener("visibilitychange", refreshIfUnchanged);
      if (refreshTimer !== undefined) window.clearTimeout(refreshTimer);
    };
  }, [connected, draft, loadSettings, savedDraftJson, saving]);

  const saveSettings = useCallback(async () => {
    if (!connected || saving) return;
    if (!draft.name.trim() || draft.name.trim().length > 120) {
      setNotice("Enter an apartment name up to 120 characters.");
      return;
    }
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(draft.effectiveFrom)) {
      setNotice("Select a valid maintenance effective month.");
      return;
    }
    const monthlyRatePaise = paiseFromRupees(draft.monthlyRate);
    if (monthlyRatePaise === null) {
      setNotice("Enter a valid monthly maintenance amount using up to two decimal places.");
      return;
    }
    setSaving(true);
    setNotice("");
    try {
      const response = await fetch("/api/admin/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...draft, monthlyRatePaise }),
      });
      if (!response.ok) throw new Error(await messageFrom(response));
      const persistedMonthlyRatePaise = await loadSettings();
      if (persistedMonthlyRatePaise === null) {
        setNotice("Settings were saved, but the latest values could not be reloaded.");
        return;
      }
      if (persistedMonthlyRatePaise !== monthlyRatePaise) {
        setNotice(`The requested maintenance rate was not saved: the database still reports ₹${rupeesFromPaise(persistedMonthlyRatePaise)}. Confirm the shared-rate migration and try again.`);
        return;
      }
      notifyFinanceUpdated();
      setNotice("Settings saved to the shared apartment database.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Settings could not be saved.");
    } finally {
      setSaving(false);
    }
  }, [connected, draft, loadSettings, saving]);

  const saveCorpusSettings = useCallback(async () => {
    if (!connected || savingCorpus || !corpusDraft.flats.length) return;
    const ratePaisePerSqFt = paiseFromRupees(corpusDraft.ratePerSqFt);
    if (ratePaisePerSqFt === null || BigInt(ratePaisePerSqFt) > 9223372036854775807n) {
      setCorpusNotice("Enter a valid Corpus Fund rate using up to two decimal places.");
      return;
    }
    const flatAreas: { flatId: string; areaSqFt: number | null }[] = [];
    for (const flat of corpusDraft.flats) {
      if (!flat.areaSqFt) {
        flatAreas.push({ flatId: flat.flatId, areaSqFt: null });
        continue;
      }
      if (!/^[1-9]\d*$/.test(flat.areaSqFt) || Number(flat.areaSqFt) > 100000) {
        setCorpusNotice(`Enter a whole-number area between 1 and 100,000 sq ft for flat ${flat.flatNumber}, or leave it blank.`);
        return;
      }
      if (BigInt(ratePaisePerSqFt) * BigInt(flat.areaSqFt) > 9223372036854775807n) {
        setCorpusNotice(`The calculated contribution for flat ${flat.flatNumber} exceeds the supported amount.`);
        return;
      }
      flatAreas.push({ flatId: flat.flatId, areaSqFt: Number(flat.areaSqFt) });
    }

    setSavingCorpus(true);
    setCorpusNotice("");
    try {
      const response = await fetch("/api/admin/settings/corpus-fund", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ratePaisePerSqFt, flatAreas }),
      });
      if (!response.ok) throw new Error(await messageFrom(response));
      const persistedJson = JSON.stringify(corpusDraft);
      savedCorpusDraftJsonRef.current = persistedJson;
      setSavedCorpusDraftJson(persistedJson);
      notifyFinanceUpdated();
      setCorpusNotice("Corpus Fund rate and flat areas saved to the shared apartment settings.");
    } catch (error) {
      setCorpusNotice(error instanceof Error ? error.message : "Corpus Fund settings could not be saved.");
    } finally {
      setSavingCorpus(false);
    }
  }, [connected, corpusDraft, savingCorpus]);

  const inviteUser = useCallback(async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!connected || inviting) return;
    setInviting(true);
    setNotice("");
    try {
      const response = await fetch("/api/admin/settings/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: userName, email: userEmail, role: userRole }),
      });
      if (!response.ok) throw new Error(await messageFrom(response));
      setUserName("");
      setUserEmail("");
      setNotice(await loadSettings() !== null
        ? "Invitation sent and apartment access assigned."
        : "Invitation sent and apartment access assigned, but the user list could not be refreshed.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "The user could not be invited.");
    } finally {
      setInviting(false);
    }
  }, [connected, inviting, loadSettings, userEmail, userName, userRole]);

  const sendWhatsAppTest = useCallback(async () => {
    if (!connected || testingWhatsApp) return;
    setTestingWhatsApp(true);
    setNotice("");
    try {
      const response = await fetch("/api/admin/settings/whatsapp-test", { method: "POST" });
      if (!response.ok) throw new Error(await messageFrom(response));
      setNotice("Test message accepted by Twilio for the configured, opted-in test recipient.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "The WhatsApp test message could not be sent.");
    } finally {
      setTestingWhatsApp(false);
    }
  }, [connected, testingWhatsApp]);

  const updateUserAccess = useCallback(async (userId: string, action: "update_role" | "deactivate" | "activate", role?: string) => {
    if (!connected || updatingUserId) return;
    setUpdatingUserId(userId);
    setNotice("");
    try {
      const response = await fetch("/api/admin/settings/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, userId, role }),
      });
      if (!response.ok) throw new Error(await messageFrom(response));
      const refreshed = await loadSettings();
      const actionLabel = action === "deactivate" ? "Apartment access deactivated." : action === "activate" ? "Apartment access reactivated." : "Apartment role updated.";
      setNotice(refreshed !== null ? actionLabel : `${actionLabel} The user list could not be refreshed.`);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "The apartment user's access was not updated.");
    } finally {
      setUpdatingUserId("");
    }
  }, [connected, loadSettings, updatingUserId]);

  const changeOwnPassword = useCallback(async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (changingPassword) return;
    const form = event.currentTarget;
    const formData = new FormData(form);
    const password = String(formData.get("newPassword") ?? "");
    const confirmation = String(formData.get("confirmPassword") ?? "");
    if (password !== confirmation) {
      setPasswordNotice({ message: "New passwords do not match.", error: true });
      return;
    }

    setChangingPassword(true);
    setPasswordNotice(null);
    try {
      const client = createAuthenticatedSupabaseBrowserClient();
      const { error } = await client.auth.updateUser({ password });
      if (error) throw error;
      form.reset();
      setPasswordNotice({
        message: "Password updated. Use the new password the next time you sign in.",
        error: false,
      });
    } catch (error) {
      setPasswordNotice({
        message: error instanceof Error ? error.message : "Password could not be updated. Please try again.",
        error: true,
      });
    } finally {
      setChangingPassword(false);
    }
  }, [changingPassword]);

  const years = useMemo(() => {
    const currentStart = Number(financialYearStart().slice(0, 4));
    return Array.from({ length: Math.max(8, currentStart - 2022 + 3) }, (_, index) => 2023 + index);
  }, []);
  const selectedFinancialYear = Number(draft.financialYearStart.slice(0, 4));
  const saveDisabled = !connected || loading || saving;
  const savedStatusLabel = loading
    ? "Loading settings"
    : !connected
      ? "Settings unavailable"
      : savedDraftJson !== null && JSON.stringify(draft) === savedDraftJson
        ? "Changes saved"
        : "Unsaved changes";

  function renderApartmentCard() {
    return <article className={`${styles.card} ${styles.apartmentCard}`}>
      <CardHeader icon={Building2} gold>{t("Apartment Details")}</CardHeader>
      <div className={styles.apartmentBody}>
        <div className={styles.buildingImage} aria-hidden="true"><Building2 size={61} /></div>
        <div className={styles.apartmentFields}>
          <label><span>{t("Apartment Name")} *</span><input value={draft.name} maxLength={120} onChange={event => updateDraft({ name: event.target.value })} disabled={!connected} /></label>
          <label><span>{t("Location")}</span><span className={styles.inputIcon}><MapPin size={15} /><input value={draft.location} maxLength={240} onChange={event => updateDraft({ location: event.target.value })} disabled={!connected} /></span></label>
          <div className={styles.apartmentStats}>
            <div><span>{t("Total Floors")}</span><strong>5</strong></div>
            <div><span>{t("Flats per Floor")}</span><strong>4</strong></div>
            <div className={styles.totalFlats}><span>{t("Total Flats")}</span><strong>20</strong></div>
          </div>
        </div>
      </div>
    </article>;
  }

  function renderFlatCard() {
    return <article className={`${styles.card} ${styles.flatCard}`}>
      <CardHeader icon={Building2} gold>{t("Flat Configuration (20 Flats)")}</CardHeader>
      <div className={styles.apartmentStats}>
        <div><span>{t("Total Floors")}</span><strong>5</strong></div>
        <div><span>{t("Flats per Floor")}</span><strong>4</strong></div>
        <div className={styles.totalFlats}><span>{t("Total Flats")}</span><strong>20</strong></div>
      </div>
      <div className={styles.flatGrid}>
        <div className={styles.flatGridHeader}><b>{t("Floor")}</b><b>{t("Flat Numbers")}</b></div>
        {[5, 4, 3, 2, 1].map(floor => <div className={styles.flatGridRow} key={floor}>
          <b>{t("Floor")} {floor}</b>
          <div>{[1, 2, 3, 4].map(number => <span key={number}>{floor}0{number}</span>)}</div>
        </div>)}
      </div>
      <p className={styles.helperText}>{t("Flat counts are fixed by the configured apartment layout.")}</p>
    </article>;
  }

  function renderMaintenanceCard() {
    return <article className={`${styles.card} ${styles.maintenanceCard}`}>
      <CardHeader icon={Coins} gold>{t("Billing Configuration")}</CardHeader>
      <label className={styles.stackedField}><span>{t("Monthly Maintenance Amount (₹)")} *</span><input type="number" min="0" step="0.01" value={draft.monthlyRate} onChange={event => updateDraft({ monthlyRate: event.target.value })} disabled={!connected} /></label>
      <label className={styles.stackedField}><span>{t("Effective From")}</span><input type="month" value={draft.effectiveFrom} onChange={event => updateDraft({ effectiveFrom: event.target.value })} disabled={!connected} /></label>
      <div className={styles.settingRow}><span>{t("Bill generation")}<small>{t("Create monthly bills automatically when an authorized admin opens that month.")}</small></span><Toggle label={t("Auto-create monthly bills")} checked={draft.autoCreateMonthlyBills} onChange={autoCreateMonthlyBills => updateDraft({ autoCreateMonthlyBills })} disabled={!connected} /></div>
      <p className={styles.helperText}>{t("Carry-forward dues, partial payments and advance payments are applied by the maintenance ledger.")}</p>
    </article>;
  }

  function renderCorpusSettingsCard() {
    const ratePaisePerSqFt = paiseFromRupees(corpusDraft.ratePerSqFt);
    const corpusAreaRows = corpusDraft.flats.filter((flat, index, flats) => {
      if (!getFlatSeriesDetails(flat.flatNumber)) return true;
      const series = flat.flatNumber.slice(-2);
      return flats.findIndex(candidate => candidate.flatNumber.slice(-2) === series) === index;
    });
    const canSave = connected && !loading && !corpusLoading && !corpusLoadError && !savingCorpus && corpusDraft.flats.length > 0
      && savedCorpusDraftJson !== JSON.stringify(corpusDraft);
    return <article className={`${styles.card} ${styles.corpusSettingsCard}`}>
      <CardHeader icon={Wallet} gold>{t("Corpus Fund Settings")}</CardHeader>
      <p className={styles.helperText}>{t("Set a Corpus Fund rate per square foot and configure the area for each flat series. Each series area applies across all floors; contributions are calculated as rate × area.")}</p>
      {corpusLoadError && <p className={styles.errorNotice} role="alert">{corpusLoadError} <button type="button" onClick={() => void loadCorpusSettings()}>{t("Retry")}</button></p>}
      {corpusLoading && <p className={styles.helperText} role="status">{t("Loading Corpus Fund configuration…")}</p>}
      <label className={styles.stackedField}><span>{t("Corpus contribution rate (₹ per sq ft)")}</span><input
        type="number"
        min="0"
        step="0.01"
        value={corpusDraft.ratePerSqFt}
        onChange={event => {
          const value = event.target.value;
          updateCorpusDraft(current => ({ ...current, ratePerSqFt: value }));
        }}
        disabled={!connected || corpusLoading || Boolean(corpusLoadError)}
      /></label>
      <div className={styles.corpusAreaList}>
        {corpusAreaRows.map(flat => {
          const seriesDetails = getFlatSeriesDetails(flat.flatNumber);
          return <label className={styles.corpusAreaRow} key={flat.flatId}>
          <span><b className={seriesDetails ? styles.corpusSeriesBadge : undefined}>{seriesDetails
            ? t("{bedroomCount}BHK · Series {series}", { bedroomCount: seriesDetails.bedroomCount, series: flat.flatNumber.slice(-2) })
            : `${t("Flat")} ${flat.flatNumber}`}</b><small>{seriesDetails
              ? t("All floors")
              : t("Floor {floorNumber}", { floorNumber: flat.floorNumber })}</small></span>
          <input
            type="number"
            min="1"
            max="100000"
            step="1"
            inputMode="numeric"
            aria-label={seriesDetails
              ? t("{bedroomCount}BHK · Series {series} area in square feet", { bedroomCount: seriesDetails.bedroomCount, series: flat.flatNumber.slice(-2) })
              : t("Flat {flatNumber} area in square feet", { flatNumber: flat.flatNumber })}
            placeholder={t("Area (sq ft)")}
            value={flat.areaSqFt}
            onChange={event => {
              const value = event.target.value;
              updateCorpusDraft(current => ({
                ...current,
                flats: current.flats.map(item => item.flatNumber.slice(-2) === flat.flatNumber.slice(-2)
                  ? { ...item, areaSqFt: value }
                  : item),
              }));
            }}
            disabled={!connected || corpusLoading || Boolean(corpusLoadError)}
          />
          <small>{t("Contribution")}: {ratePaisePerSqFt === null ? "—" : corpusContributionLabel(corpusDraft.ratePerSqFt, flat.areaSqFt)}</small>
        </label>;
        })}
        {!corpusDraft.flats.length && <p className={styles.helperText}>{t("No active flats were returned by the apartment settings service.")}</p>}
      </div>
      {corpusNotice && <p className={corpusNotice.includes("could not") || corpusNotice.includes("Enter") || corpusNotice.includes("exceeds") ? styles.errorNotice : styles.successNotice} role="status">{corpusNotice}</p>}
      <div className={styles.cardSave}><SaveButton onClick={() => void saveCorpusSettings()} disabled={!canSave}>{savingCorpus ? t("Saving…") : t("Save Corpus Fund Settings")}</SaveButton></div>
    </article>;
  }

  function renderFinancialYearCard() {
    return <article className={`${styles.card} ${styles.financialYearCard}`}>
      <CardHeader icon={CalendarDays} gold>{t("Financial Year")}</CardHeader>
      <label className={styles.stackedField}><span>{t("Financial Year")} *</span><span className={styles.selectIcon}><select
        aria-label={t("Financial year")}
        value={selectedFinancialYear}
        onChange={event => updateDraft({ financialYearStart: `${event.target.value}-04-01` })}
        disabled={!connected}
      >{years.map(year => <option value={year} key={year}>Apr {year} – Mar {year + 1}</option>)}</select><ChevronDown size={16} /></span></label>
      <div className={styles.tip}><Info size={16} />{t("Used for annual reports and summaries.")}</div>
    </article>;
  }

  function renderUsersCard() {
    return <article className={`${styles.card} ${styles.usersCard}`}>
      <CardHeader icon={Users}>{t("User & Admin Access")}</CardHeader>
      {userDirectoryMessage && <p className={styles.integrationNote} role="status">{userDirectoryMessage}</p>}
      <div className={styles.userList}>
        {users.map(user => <div className={styles.userRow} key={user.id}>
          <span className={styles.userAvatar}><Users size={17} /></span>
          <span className={styles.userIdentity}>
            <b>{user.id === currentUserId ? "Admin (You)" : user.email ?? "Apartment user"}</b>
            <small>{user.id === currentUserId ? "Full access to all modules" : user.active ? user.email ?? `Account ${user.id.slice(0, 8)}` : t("Inactive")}</small>
          </span>
          <span className={`${styles.roleBadge} ${user.role === "super_admin" ? styles.roleSuper : user.role === "committee" ? styles.roleCommittee : styles.roleResident}`}>{user.role.replace("_", " ")}</span>
          {currentUserRole === "super_admin" && user.id !== currentUserId && <details className={styles.userActions}>
            <summary aria-label={t("Manage access for {email}", { email: user.email ?? user.id })}><MoreVertical size={17} /></summary>
            <div>
              {user.active && <label><span>{t("Role")}</span><select
                aria-label={t("Role for {email}", { email: user.email ?? user.id })}
                value={user.role}
                onChange={event => void updateUserAccess(user.id, "update_role", event.target.value)}
                disabled={updatingUserId === user.id}
              >
                {["super_admin", "admin", "treasurer", "committee", "viewer"].map(role => <option value={role} key={role}>{t(role.replace("_", " "))}</option>)}
              </select></label>}
              <button type="button" onClick={() => void updateUserAccess(user.id, user.active ? "deactivate" : "activate")} disabled={updatingUserId === user.id}>
                {t(user.active ? "Deactivate access" : "Activate access")}
              </button>
            </div>
          </details>}
        </div>)}
        {!users.length && !userDirectoryMessage && <p className={styles.helperText}>{loading ? t("Loading users…") : t("No active apartment users were found.")}</p>}
      </div>
      {currentUserRole === "super_admin" && <ValidatedForm className={styles.inviteForm} onSubmit={event => void inviteUser(event)}>
        <label><span>{t("Name")}</span><input value={userName} maxLength={120} onChange={event => setUserName(event.target.value)} required disabled={!connected} /></label>
        <label><span>{t("Email")}</span><input type="email" value={userEmail} onChange={event => setUserEmail(event.target.value)} required disabled={!connected} /></label>
        <label><span>{t("Role")}</span><select value={userRole} onChange={event => setUserRole(event.target.value)} disabled={!connected}>
          <option value="committee">{t("Committee")}</option>
          <option value="viewer">{t("Resident / Viewer")}</option>
          <option value="treasurer">{t("Treasurer")}</option>
          <option value="admin">{t("Admin")}</option>
          <option value="super_admin">{t("Super Admin")}</option>
        </select></label>
        <button type="submit" className={styles.outlineButton} disabled={!connected || inviting}><Plus size={16} />{inviting ? t("Inviting…") : t("Add User")}</button>
      </ValidatedForm>}
    </article>;
  }

  function renderPasswordCard() {
    return <article className={`${styles.card} ${styles.securityCard}`}>
      <CardHeader icon={KeyRound}>{t("Change Password")}</CardHeader>
      <p className={styles.helperText}>{t("Update the password for your signed-in Supabase account. This only changes your own login password.")}</p>
      {passwordNotice && <p className={passwordNotice.error ? styles.errorNotice : styles.successNotice} role={passwordNotice.error ? "alert" : "status"}>{t(passwordNotice.message)}</p>}
      <ValidatedForm className={styles.passwordForm} onSubmit={event => void changeOwnPassword(event)}>
        <label className={styles.stackedField}>
          <span>{t("New password")}</span>
          <input name="newPassword" type="password" autoComplete="new-password" minLength={8} required disabled={changingPassword} />
        </label>
        <label className={styles.stackedField}>
          <span>{t("Confirm new password")}</span>
          <input name="confirmPassword" type="password" autoComplete="new-password" minLength={8} required disabled={changingPassword} />
        </label>
        <button type="submit" className={styles.outlineButton} disabled={changingPassword}>
          {t(changingPassword ? "Updating password…" : "Update Password")}
        </button>
      </ValidatedForm>
    </article>;
  }

  function renderNotificationsCard() {
    const entries: [keyof NotificationPreferences, string, typeof Bell][] = [
      ["maintenanceDue", "Maintenance due reminders", Coins],
      ["amcRenewal", "AMC renewal reminders", Settings],
      ["monthlyAccount", "Monthly account published", ChartNoAxesCombined],
      ["generalNotices", "General notices & updates", Bell],
    ];
    return <article className={`${styles.card} ${styles.notificationsCard}`}>
      <CardHeader icon={Bell} gold>{t("Maintenance Notifications")}</CardHeader>
      <div className={styles.preferenceList}>{entries.map(([key, label, Icon]) => <div className={styles.preferenceRow} key={key}>
        <Icon size={16} /><span>{t(label)}</span><Toggle
          label={t(label)}
          checked={draft.notificationPreferences[key]}
          onChange={checked => updateDraft({ notificationPreferences: { ...draft.notificationPreferences, [key]: checked } })}
          disabled={!connected}
        />
      </div>)}</div>
    </article>;
  }

  function renderWhatsAppCard() {
    return <article className={`${styles.card} ${styles.whatsappCard}`}>
      <CardHeader icon={MessageCircle}>{t("WhatsApp Reminders")}</CardHeader>
      <div className={styles.settingRow}><span>{t("Send WhatsApp reminders")}</span><Toggle label={t("Send WhatsApp reminders")} checked={draft.whatsappRemindersEnabled} onChange={whatsappRemindersEnabled => updateDraft({ whatsappRemindersEnabled })} disabled={!connected} /></div>
      <label className={styles.settingRow}><span>{t("Reminder before due date")}</span><select aria-label={t("Reminder before due date")} value={draft.whatsappReminderDays} onChange={event => updateDraft({ whatsappReminderDays: Number(event.target.value) })} disabled={!connected}>
        {[1, 3, 5, 7, 10, 15].map(days => <option key={days} value={days}>{days} {t("Days")}</option>)}
      </select></label>
      <div className={styles.settingRow}><span>{t("Also send for pending flats")}</span><Toggle label={t("Also send for pending flats")} checked={draft.whatsappIncludePendingFlats} onChange={whatsappIncludePendingFlats => updateDraft({ whatsappIncludePendingFlats })} disabled={!connected} /></div>
      <p className={styles.helperText}>{t("Automated reminders require resident consent and a scheduled delivery service. Test sends only to the configured opt-in number.")}</p>
      <div className={styles.cardSave}><button type="button" className={styles.outlineButton} onClick={() => void sendWhatsAppTest()} disabled={!connected || testingWhatsApp}><MessageCircle size={16} />{testingWhatsApp ? t("Sending…") : t("Test WhatsApp")}</button></div>
    </article>;
  }

  function renderBackupCard() {
    const lastBackupLabel = backupStatus?.latestBackup
      ? new Date(backupStatus.latestBackup.insertedAt).toLocaleString("en-IN", {
        day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
      })
      : t("No completed backup reported");
    return <article className={`${styles.card} ${styles.backupCard}`}>
      <div className={styles.cardHeaderRow}>
        <CardHeader icon={Database} gold>{t("Database & Backup Status")}</CardHeader>
        <button type="button" className={styles.iconAction} aria-label={t("Refresh backup status")} onClick={() => void loadBackups()} disabled={refreshingBackups}><RefreshCw size={15} className={refreshingBackups ? styles.spinning : ""} /></button>
      </div>
      <div className={styles.backupTiles}>
        <div className={`${styles.backupTile} ${connected ? styles.backupGood : styles.backupWarning}`}>
          {connected ? <CheckCircle2 size={22} /> : <Info size={22} />}
          <span><b>{connected ? t("Database: Connected") : t("Database status unavailable")}</b><small>{connected ? t("Supabase") : t("Sign in and apply migrations")}</small></span>
        </div>
        <div className={styles.backupTile}>
          <Cloud size={21} />
          <span><b>{t("Last Backup")}</b><small>{backupStatus ? lastBackupLabel : backupMessage || t("Loading backup status…")}</small><em className={backupStatus?.latestBackup ? styles.successBadge : ""}>{backupStatus?.latestBackup?.status ?? t("Not connected")}</em></span>
        </div>
        <div className={styles.backupTile}>
          <HardDrive size={21} />
          <span><b>{t("Supabase Backups")}</b><small>{backupStatus?.pitrEnabled ? t("Point-in-time recovery enabled") : backupStatus?.walgEnabled ? t("Platform-managed daily backups") : t("Status unavailable")}</small><em>{t("Managed in Supabase")}</em></span>
        </div>
      </div>
      <p className={styles.helperText}>{t("Daily backup timing and retention are controlled by the Supabase project plan; this page reports status only.")}</p>
    </article>;
  }

  function renderPublicPageCard() {
    return <article className={`${styles.card} ${styles.publicPageCard}`}>
      <CardHeader icon={Globe} gold>{t("Public Page")}</CardHeader>
      <p className={styles.helperText}>{t("Publish financial summaries and approved notices for residents. Public information remains limited to approved, non-sensitive data.")}</p>
      <a className={styles.outlineButton} href="/" target="_blank" rel="noreferrer"><Globe size={15} />{t("View Public Page")}</a>
    </article>;
  }

  const tabHeading: Record<SettingsTab, string> = {
    General: "General Settings",
    Maintenance: "Maintenance Settings",
    Notifications: "Notification Settings",
    "Users & Access": "Users & Access",
    System: "System Settings",
  };
  const tabDescription: Record<SettingsTab, string> = {
    General: "Apartment details, flat configuration and financial year.",
    Maintenance: "Configure monthly maintenance, billing and payment options.",
    Notifications: "Configure email notifications and WhatsApp reminders.",
    "Users & Access": "Manage admin users, roles and permissions.",
    System: "Database, backup status and public page.",
  };
  const tabContent = activeTab === "General"
    ? <div className={`${styles.settingsGrid} ${styles.settingsGridGeneral}`}>{renderApartmentCard()}{renderFlatCard()}{renderFinancialYearCard()}</div>
    : activeTab === "Maintenance"
      ? <div className={`${styles.settingsGrid} ${styles.settingsGridFocused}`}>{renderMaintenanceCard()}{renderCorpusSettingsCard()}</div>
      : activeTab === "Notifications"
        ? <div className={`${styles.settingsGrid} ${styles.settingsGridFocused}`}>{renderNotificationsCard()}{renderWhatsAppCard()}</div>
        : activeTab === "Users & Access"
          ? <div className={`${styles.settingsGrid} ${styles.settingsGridFocused}`}>{renderUsersCard()}{renderPasswordCard()}</div>
          : <div className={`${styles.settingsGrid} ${styles.settingsGridFocused} ${styles.settingsGridBackup}`}>{renderBackupCard()}{renderPublicPageCard()}</div>;

  return <section className={styles.settingsPage} aria-label={t("Settings")}>
    <div className={styles.tabs} role="tablist" aria-label={t("Settings sections")}>
      {tabs.map(({ label, icon: Icon }) => <button
        type="button"
        role="tab"
        id={`settings-tab-${label.toLowerCase().replace(/[^a-z]+/g, "-")}`}
        aria-controls="settings-tab-panel"
        aria-selected={activeTab === label}
        tabIndex={activeTab === label ? 0 : -1}
        className={activeTab === label ? styles.activeTab : ""}
        key={label}
        onClick={() => setActiveTab(label)}
        onKeyDown={event => {
          const currentIndex = tabs.findIndex(tab => tab.label === label);
          const nextIndex = event.key === "ArrowRight" ? (currentIndex + 1) % tabs.length
            : event.key === "ArrowLeft" ? (currentIndex + tabs.length - 1) % tabs.length
              : event.key === "Home" ? 0
                : event.key === "End" ? tabs.length - 1
                  : -1;
          if (nextIndex < 0) return;
          event.preventDefault();
          const nextTab = tabs[nextIndex];
          setActiveTab(nextTab.label);
          event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[nextIndex]?.focus();
        }}
      ><Icon size={17} /><span>{t(label)}</span></button>)}
    </div>
    <div className={styles.settingsSectionHeading}>
      <Settings size={27} aria-hidden="true" />
      <div><h2>{t(tabHeading[activeTab])}</h2><p>{t(tabDescription[activeTab])}</p></div>
    </div>
    {loadError && <div className={styles.errorNotice} role="alert">
      <span>{loadError} {t("Displayed values are reference defaults and have not been saved.")}</span>
      <button type="button" onClick={() => { void loadSettings(); void loadBackups(); }}>{t("Retry")}</button>
    </div>}
    {notice && <p className={/could not|not saved|^Enter |^Select |^Shorten /.test(notice) ? styles.errorNotice : styles.successNotice} role={/could not|not saved|^Enter |^Select |^Shorten /.test(notice) ? "alert" : "status"}>{t(notice)}</p>}
    <div id="settings-tab-panel" role="tabpanel" aria-labelledby={`settings-tab-${activeTab.toLowerCase().replace(/[^a-z]+/g, "-")}`} className={styles.settingsTabPanel}>
      {tabContent}
    </div>
    <div className={styles.settingsFooter}>
      <div className={styles.settingsSavedStatus} role="status">
        <CheckCircle2 size={18} />
        <span>{t(savedStatusLabel)}</span>
      </div>
      <div className={styles.footerSave}><SaveButton onClick={() => void saveSettings()} disabled={saveDisabled}>{saving ? t("Saving…") : t("Save Changes")}</SaveButton></div>
    </div>
  </section>;
}

