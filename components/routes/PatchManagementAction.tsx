"use client";
import { useCallback, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {useRouter} from "next/navigation";
import { useAppFields } from "../application/AppProvider";
import { useConfirmation } from "../application/ConfirmationProvider";
import { AdminModal } from "./AdminModal";
import { AdminPatchEditor } from "./AdminPatchEditor";
export function PatchManagementAction({ version }: { version?: string }) {
  const { authUser } = useAppFields(["authUser"]);
  const [open, setOpen] = useState(false);
  const router=useRouter(),changed=useRef(false),removed=useRef(false);
  const confirm = useConfirmation();
  const [state, setState] = useState({ dirty: false, busy: false });
  const latestState = useRef(state);
  const handleState = useCallback((next: typeof state) => { latestState.current = next; setState(next); }, []);
  async function close() {
    if (latestState.current.busy) return;
    if (
      latestState.current.dirty &&
      !(await confirm({
        title: "Discard changes",
        consequence: "Unsaved edits will be lost.",
        confirmLabel: "Discard",
      }))
    )
      return;
    if (latestState.current.busy) return;
    setOpen(false);
    handleState({ dirty: false, busy: false });
    if(changed.current){if(version&&removed.current)router.replace("/updates");else router.refresh();}
    changed.current=false;removed.current=false;
  }
  if (!authUser?.roles?.includes("administrator")) return null;
  return (
    <>
      <button className="bb-button" type="button" onClick={() => setOpen(true)}>
        {version ? "Edit Article" : "Manage Articles"}
      </button>
      {open && createPortal(
        <AdminModal title="Website Updates" wide busy={state.busy} onClose={() => void close()}>
          <AdminPatchEditor initialVersion={version} onState={handleState} onPublicChange={(key,hidden)=>{changed.current=true;if(key===version)removed.current=hidden;}} />
        </AdminModal>, document.body
      )}
    </>
  );
}
