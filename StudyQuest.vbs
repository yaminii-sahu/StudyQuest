Set WshShell = CreateObject("WScript.Shell")
WshShell.CurrentDirectory = "C:\projects\studyquest"
WshShell.Run "pythonw.exe desktop\app.py", 0, False
