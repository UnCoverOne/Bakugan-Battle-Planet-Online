import type {Metadata} from "next";
import {Suspense} from "react";
import {ManagedSeriesResult} from "../../../../components/routes/ManagedSeriesResult";
export const metadata:Metadata={title:"Match Result"};
export default function ResultPage(){return <Suspense fallback={<p role="status">Recovering result…</p>}><ManagedSeriesResult/></Suspense>;}
