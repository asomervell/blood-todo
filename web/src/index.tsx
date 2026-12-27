import { render } from "solid-js/web";
import "./app.css";
import App from "./App";

const saved = typeof localStorage !== "undefined" ? localStorage.getItem("theme") : null;
document.documentElement.setAttribute("data-theme", saved === "dark" ? "dark" : "light");

render(() => <App />, document.getElementById("root")!);
