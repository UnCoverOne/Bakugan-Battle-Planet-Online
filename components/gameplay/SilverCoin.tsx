import type {CSSProperties, RefObject} from "react";
import {COIN_FACES, type coinFlipPose} from "./coinFlipPresentationState";
import styles from "./SilverCoin.module.css";

const edgeSegments = Array.from({length: 48}, (_, i) => i * 360 / 48);

export function SilverCoin({coinRef, pose, settled}: {
  coinRef: RefObject<HTMLDivElement | null>;
  pose: ReturnType<typeof coinFlipPose>;
  settled: boolean;
}) {
  const variables = {"--coin-scale": pose.scale, "--coin-angle": `${pose.rotation}deg`, "--coin-light": pose.light} as CSSProperties;
  return <div ref={coinRef} className={styles.root} style={variables} data-settled={settled}>
    <div className={styles.shadow}/>
    <div className={styles.lift}>
      <div className={styles.body}>
        {edgeSegments.map(angle => <div key={angle} className={styles.edge} style={{"--edge-angle": `${angle}deg`} as CSSProperties}/>)}
        {Object.entries(COIN_FACES).map(([side, face]) => <div key={side} className={styles.face} data-side={side}>
          <div className={styles.field}>
            <div className={styles.relief} style={{"--symbol": `url("${face.asset}")`} as CSSProperties}><div className={styles.symbol}/></div>
          </div>
        </div>)}
      </div>
    </div>
  </div>;
}
