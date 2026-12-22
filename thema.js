/* Farbschema vor dem Zeichnen setzen, damit nichts aufblitzt. Gespeichert nur auf diesem Gerät. */
(function(){
  "use strict";
  var DUNKEL = {dunkel:1, mitternacht:1, grau:1, schwarz:1};
  var mq = window.matchMedia("(prefers-color-scheme: dark)");
  function lies(){ try{ return JSON.parse(localStorage.getItem("einkauf.thema")) || "auto"; }catch(e){ return "auto"; } }
  function setze(t){
    var echt = t === "auto" ? (mq.matches ? "dunkel" : "hell") : t;
    var r = document.documentElement;
    r.setAttribute("data-thema", echt);
    r.style.colorScheme = DUNKEL[echt] ? "dark" : "light";
  }
  window.THEMA = {lies: lies, setze: setze};
  setze(lies());
  mq.addEventListener("change", function(){ if(lies() === "auto") setze("auto"); });
})();
