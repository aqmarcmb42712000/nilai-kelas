import "../tampilan.css";
import { createFileRoute } from "@tanstack/react-router";
import { LembarApp } from "@/components/lembar-app";

export const Route = createFileRoute("/")({
  component: LembarApp,
});
