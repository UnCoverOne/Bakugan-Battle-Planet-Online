"use client";
import {useState} from "react";
import {useAppFields} from "../application/AppProvider";
import {AdminModal} from "./AdminModal";
import {AdminPatchEditor} from "./AdminPatchEditor";
export function PatchManagementAction({version}:{version?:string}){const {authUser}=useAppFields(["authUser"]);const [open,setOpen]=useState(false);if(!authUser?.roles?.includes("administrator"))return null;return <><button className="bb-button" type="button" onClick={()=>setOpen(true)}>{version?"Edit Patch":"Manage Patches"}</button>{open&&<AdminModal title="Patch Notes" wide onClose={()=>setOpen(false)}><AdminPatchEditor initialVersion={version}/></AdminModal>}</>}
