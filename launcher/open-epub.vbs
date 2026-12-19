' Silent fallback launcher for .epub files (runs without a console window)
Set objShell = CreateObject("WScript.Shell")
Set objFSO = CreateObject("Scripting.FileSystemObject")

strRoot = objFSO.GetParentFolderName(objFSO.GetParentFolderName(WScript.ScriptFullName))
strCmd = "node """ & strRoot & "\server\index.js"" --open-app"

If WScript.Arguments.Count > 0 Then
  strCmd = strCmd & " """ & WScript.Arguments(0) & """"
End If

objShell.CurrentDirectory = strRoot
objShell.Run strCmd, 0, False
