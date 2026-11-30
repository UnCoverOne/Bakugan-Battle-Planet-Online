import type {Metadata} from "next";
import {Suspense} from "react";
import {LoadingScreen} from "../../../../components/application/LoadingScreen";
import {ManagedSeriesResult} from "../../../../components/routes/ManagedSeriesResult";
export const metadata:Metadata={title:"Match Result"};
export default function ResultPage(){return <Suspense fallback={<LoadingScreen label="Loading result…"/>}><ManagedSeriesResult/></Suspense>;}
