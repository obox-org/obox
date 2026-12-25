; obox Windows NSIS custom uninstaller hook
; Displays a confirmation dialog asking the user whether to continue uninstalling obox.

!macro customUnInit
  ${IfNot} ${Silent}
    StrCmp $LANGUAGE 2052 0 +3
      MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 "确定要卸载 obox 吗？点击「是」继续卸载，点击「否」取消。" IDYES +2
      Abort
      Goto _obox_uninit_done
    MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 "Are you sure you want to uninstall obox? Click Yes to continue or No to cancel." IDYES +2
    Abort
    _obox_uninit_done:
  ${EndIf}
!macroend
