import { FileText } from "lucide-react";
import React from "react";

function OpenfileLogo() {
  return (
    <div className="w-7 h-7 bg-[#FFD400] border-[1.5px] border-[#111111] rounded-md flex items-center justify-center shadow-[1px_1px_0px_0px_#111111]">
      <FileText className="w-3.5 h-3.5 text-black" strokeWidth={2.25} />
    </div>
  );
}

export default OpenfileLogo;
