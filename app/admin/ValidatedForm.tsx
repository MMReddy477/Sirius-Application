"use client";

import { useEffect, useId, useState, type ComponentPropsWithRef } from "react";
import { CircleAlert } from "lucide-react";
import { useLanguage } from "@/src/lib/language";
import { controlError } from "@/src/lib/forms/validation";
import styles from "./validated-form.module.css";

type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
type Issue = { control: Control; label: string; message: string };

function issueFor(control: Control): Issue | null {
  const message = controlError(control);
  if (!message) return null;
  const label = control.getAttribute("aria-label") || control.labels?.[0]?.querySelector("span")?.textContent || control.labels?.[0]?.textContent || control.name;
  return { control, label: (label ?? "").replace(/\s*\*\s*/g, "").trim(), message };
}

/** Keep validation visible inside the form, including dialogs, in both languages. */
export default function ValidatedForm({ children, onSubmit, onInput, onChange, onReset, onInvalidCapture, ...props }: ComponentPropsWithRef<"form">) {
  const { t } = useLanguage();
  const [issues, setIssues] = useState<Issue[]>([]);
  const id = useId();
  useEffect(() => {
    const previous = issues.map(({ control }, index) => {
      const invalid = control.getAttribute("aria-invalid");
      const describedBy = control.getAttribute("aria-describedby");
      control.setAttribute("aria-invalid", "true");
      control.setAttribute("aria-describedby", [describedBy, `${id}-${index}`].filter(Boolean).join(" "));
      return () => {
        if (invalid === null) control.removeAttribute("aria-invalid"); else control.setAttribute("aria-invalid", invalid);
        if (describedBy === null) control.removeAttribute("aria-describedby"); else control.setAttribute("aria-describedby", describedBy);
      };
    });
    return () => previous.forEach(restore => restore());
  }, [issues, id]);

  function revalidate() {
    setIssues(current => current.flatMap(({ control }) => {
      if (!control.isConnected) return [];
      const issue = issueFor(control);
      return issue ? [issue] : [];
    }));
  }

  return <form {...props} noValidate onInvalidCapture={event => { event.preventDefault(); onInvalidCapture?.(event); }} onSubmit={event => {
    const controls = Array.from(event.currentTarget.elements).filter((control): control is Control =>
      control instanceof HTMLInputElement || control instanceof HTMLSelectElement || control instanceof HTMLTextAreaElement);
    const errors = controls.flatMap(control => { const issue = issueFor(control); return issue ? [issue] : []; });
    setIssues(errors);
    if (errors.length) {
      event.preventDefault();
      event.currentTarget.checkValidity();
      errors[0].control.focus();
      return;
    }
    onSubmit?.(event);
  }} onInput={event => { revalidate(); onInput?.(event); }} onChange={event => { revalidate(); onChange?.(event); }} onReset={event => { setIssues([]); onReset?.(event); }}>
    {children}
    {issues.length > 0 && <div className={styles.errors} role="alert" data-testid="form-errors">
      <strong><CircleAlert size={16} aria-hidden="true" />{t("Please check the highlighted fields.")}</strong>
      <ul>{issues.map((issue, index) => <li id={`${id}-${index}`} key={index}><button type="button" onClick={() => issue.control.focus()}>{issue.label && <b>{issue.label}: </b>}{t(issue.message)}</button></li>)}</ul>
    </div>}
  </form>;
}
