import { useState } from "react";
import { api, ApiError } from "../api.js";

/**
 * "Your data" on the account page (Task 7). Downloads one JSON file with the account's details, sites, projects, brand
 * kits, template favourites and a list of media files. It is open whether or not the current terms have been accepted.
 */
export function DataExportSection() {
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState<string | null>(null);

  const download = async () => {
    setBusy(true);
    setError(null);
    setStatus("Preparing your file…");
    try {
      const { blob, filename } = await api.exportData();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setStatus(`Your file ${filename} has been downloaded.`);
    } catch (err) {
      setStatus("");
      setError(err instanceof ApiError ? err.message : "Could not prepare your file. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby="your-data-heading">
      <h2 id="your-data-heading">Your data</h2>
      <p className="muted">
        Download a copy of your account details, websites, projects, brand kits and template favourites as one JSON file.
        Media files are listed with their addresses, not included in the file.
      </p>
      <button type="button" className="btn" onClick={() => void download()} disabled={busy}>{busy ? "Preparing…" : "Export my data"}</button>
      <p className="muted" role="status" aria-live="polite">{status}</p>
      {error && <p className="form-error" role="alert">{error}</p>}
    </section>
  );
}
