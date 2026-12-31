Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
[System.Windows.Forms.Application]::EnableVisualStyles()
$window = New-Object System.Windows.Forms.Form
$window.Text = "Skydive Test $PID"
$window.ClientSize = New-Object System.Drawing.Size(600, 360)
$window.StartPosition = "CenterScreen"
$window.BackColor = [System.Drawing.Color]::White
$field = New-Object System.Windows.Forms.TextBox
$field.Bounds = New-Object System.Drawing.Rectangle(40, 65, 480, 60)
$field.Font = New-Object System.Drawing.Font("Segoe UI", 18)
$button = New-Object System.Windows.Forms.Button
$button.Bounds = New-Object System.Drawing.Rectangle(40, 170, 350, 100)
$button.Text = "Schedule"
$button.Font = New-Object System.Drawing.Font("Segoe UI", 24)
$window.Controls.AddRange(@($field, $button))
$button.Add_Click({ [Console]::WriteLine("received=" + $field.Text) })
$window.Add_Shown({
    $window.Activate()
    [void]$field.Focus()
    [Console]::WriteLine($window.Text)
})
[System.Windows.Forms.Application]::Run($window)
