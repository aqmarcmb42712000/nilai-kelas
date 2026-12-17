import "../tampilan.css";
import { createFileRoute } from "@tanstack/react-router";
import { Sinkron } from "@/components/sinkron";
import { LembarApp } from "@/components/lembar-app";

export const Route = createFileRoute("/")({
  component: () => (
    <>
      <LembarApp />
      <Sinkron />
    </>
  ),
});
