import { render } from "preact";
import { App } from "./app";
import { initTelegram } from "./telegram";
import "./styles.css";

initTelegram();
render(<App />, document.getElementById("app")!);
