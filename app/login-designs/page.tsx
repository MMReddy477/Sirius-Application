import Link from "next/link";
import styles from "./page.module.css";

const designs = [
  { key: "dark", number: "01", title: "Password drop", description: "A quiet dark card. Incorrect password dots fall and bounce away." },
  { key: "green", number: "02", title: "Catch the button", description: "A glowing green form. The button settles when both fields are filled." },
  { key: "wave", number: "03", title: "Welcome in waves", description: "A blue introduction that opens into a flowing, colorful login screen." },
];

export default function LoginDesigns() {
  return <main className={styles.page}>
    <header className={styles.header}><div><p>MY ABODE THE SIRIUS</p><h1>One login. All three details.</h1><span>Emerald waves, a glowing green button, and falling password dots.</span></div><Link href="/admin?preview=1">Open combined login →</Link></header>
    <section className={styles.combined}><div className={styles.title}><span>★</span><h2>Combined mobile login</h2><Link href="/admin?preview=1">Open screen ↗</Link></div><div className={styles.phone}><iframe title="Combined mobile login preview" src="/admin?preview=1" /></div></section>
    <div className={styles.grid}>{designs.map(design => <section key={design.key} className={styles.design}>
      <div className={styles.title}><span>{design.number}</span><h2>{design.title}</h2><Link href={`/admin?login=${design.key}&preview=1`}>Open screen ↗</Link></div>
      <div className={styles.phone}><iframe title={`${design.title} login preview`} src={`/admin?login=${design.key}&preview=1`} /></div>
      <p>{design.description}</p>
    </section>)}</div>
  </main>;
}
