"use client";
import { useState } from "react";
import { useAppFields } from "../application/AppProvider";
import { useConfirmation } from "../application/ConfirmationProvider";
import { AdminModal } from "./AdminModal";
import { AdminPatchEditor } from "./AdminPatchEditor";
export function PatchManagementAction({ version }: { version?: string }) {
  const { authUser } = useAppFields(["authUser"]);
  const [open, setOpen] = useState(false);
  const confirm = useConfirmation();
  const [state, setState] = useState({ dirty: false, busy: false });
  async function close() {
    if (state.busy) return;
    if (
      state.dirty &&
      !(await confirm({
        title: "Discard changes",
        consequence: "Unsaved edits will be lost.",
        confirmLabel: "Discard",
      }))
    )
      return;
    setOpen(false);
    setState({ dirty: false, busy: false });
  }
  if (!authUser?.roles?.includes("administrator")) return null;
  return (
    <>
      <button className="bb-button" type="button" onClick={() => setOpen(true)}>
        {version ? "Edit Patch" : "Manage Patches"}
      </button>
      {open && (
        <AdminModal title="Patch Notes" wide busy={state.busy} onClose={() => void close()}>
          <AdminPatchEditor initialVersion={version} onState={setState} />
        </AdminModal>
      )}
    </>
  );
}
