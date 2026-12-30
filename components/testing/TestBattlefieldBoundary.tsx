"use client";
import {Component,type ErrorInfo,type ReactNode} from "react";
import {SystemState} from "../application/SystemState";
import styles from "./TestingWorkspace.module.css";

type Props={children:ReactNode;onError:(message:string)=>void;onRetry:()=>void;onDiagnostics:()=>void};
type State={message:string|null};

/** A faulty presentation must not unmount the authoritative test worker,
 * history, or administrator tools. Recovery remounts just the battlefield. */
export class TestBattlefieldBoundary extends Component<Props,State>{
  state:State={message:null};
  static getDerivedStateFromError(error:Error):State{
    return {message:error.message||"Unexpected gameplay presentation error."};
  }
  componentDidCatch(error:Error,info:ErrorInfo){
    console.error("Testing battlefield presentation error",error,info.componentStack);
    this.props.onError(error.message||"Unexpected gameplay presentation error.");
  }
  render(){
    if(this.state.message!==null)return <div className={styles.state}><SystemState variant="section" tone="error" title="Gameplay presentation paused" description="The test state and timeline have been preserved. Retry the battlefield or inspect Diagnostics before continuing." actions={<><button type="button" className="bb-button bb-button--primary" onClick={this.props.onRetry}>Retry battlefield</button><button type="button" className="bb-button" onClick={this.props.onDiagnostics}>Diagnostics</button></>}><small>{this.state.message}</small></SystemState></div>;
    return this.props.children;
  }
}
